import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { buildApi } from '../src/server/api'
import { demoPassword, Store } from '../src/server/store'
import { defaultPrefs, type PostDetail, type Replan, type Trip } from '../src/domain/model'
import { blank, itemAt } from '../src/domain/planning'
import { fixturePlaces } from '../data/fixtures/places'

test('SQLite demo seed is idempotent and persists across restarts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jeju-persistence-'))
  const path = join(dir, 'demo.sqlite')
  try {
    const store = new Store(path)
    store.seed()
    store.seed()
    const trip = store.putTrip(blank(defaultPrefs(), 'Persistent'), 'demo-a')
    assert.equal(store.places().length, 46)
    store.db.close()
    const reopened = new Store(path)
    assert.equal(reopened.trip(trip.id, 'demo-a')?.title, 'Persistent')
    assert.equal(reopened.trip(trip.id, 'demo-b'), undefined)
    reopened.db.close()
  } finally { rmSync(dir, { force: true, recursive: true }) }
})

test('T02–T26, T29–T30 — auth, permissions, edits, replans, publishing, interactions, share revocation and analytics', async () => {
  const store = new Store(':memory:')
  store.seed()
  const app = express()
  app.use('/api', buildApi(store))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address === 'object')
  let root = 'http://127.0.0.1:' + address.port + '/api'
  async function request(path: string, method = 'GET', body?: unknown, cookie = '', headers: Record<string, string> = {}) {
    const response = await fetch(root + path, { method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'X-Jeju-Request': '1', 'Content-Type': 'application/json', Cookie: cookie, ...headers } })
    return { status: response.status, cookie: response.headers.get('set-cookie') ?? '', data: (await response.json()).data }
  }
  const signin = async (email: string) => {
    const response = await request('/auth/login', 'POST', { email, password: demoPassword })
    assert.equal(response.status, 200)
    assert.match(response.cookie, /HttpOnly.*SameSite=Lax/)
    return response.cookie.split(';')[0]
  }
  try {
    const a = await signin('traveler@example.test')
    const b = await signin('companion@example.test')
    const admin = await signin('admin@example.test')
    const places = await request('/places?q=Seongsan&region=east&tag=nature')
    assert.equal(places.data.total, 1)
    assert.equal((await request('/places/cheonj i')).status, 400)
    assert.equal((await request('/places/yongmeori')).data.price, null)
    assert.equal((await request('/weather')).data.state, 'unknown')
    assert.equal((await request('/auth/logout', 'POST', undefined, a, { Origin: 'https://example.test' })).status, 403)
    const generated = await request('/plans/generate', 'POST', { prefs: { ...defaultPrefs(), consent: true }, key: 'run-one', title: 'Recommended' })
    assert.equal(generated.status, 200)
    assert(generated.data.trip.days[0].items.length)
    const prefs = { ...defaultPrefs(), consent: true, from: 'hyeopjae', stay: 'osulloc' }
    const draft = blank(prefs, 'Test trip')
    draft.days[0].items = [{ ...itemAt(fixturePlaces[0], 580), note: 'SECRET NOTE', visit: 'done' }, itemAt(fixturePlaces[2], 720)]
    assert.equal((await request('/trips', 'POST', draft)).status, 401)
    const saved: Trip = (await request('/trips', 'POST', draft, a)).data
    const path = '/trips/' + saved.id
    assert.equal((await request('/trips', 'POST', draft, a)).data.revision, saved.revision)
    assert.equal((await request(path, 'GET', undefined, b)).status, 404)
    assert.equal((await request(path, 'PATCH', saved, b)).status, 404)
    assert.equal((await request(path, 'DELETE', { revision: saved.revision }, b)).status, 404)
    const concurrent = await Promise.all([request(path, 'PATCH', { ...saved, title: 'Edit A' }, a), request(path, 'PATCH', { ...saved, title: 'Edit B' }, a)])
    assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 409])
    const edited: Trip = concurrent.find(result => result.status === 200)!.data
    const proposal: Replan = (await request(path + '/replan', 'POST', { trigger: 'rain', day: 0, delay: 30, place: null, now: null }, a)).data
    assert.equal((await request(path, 'GET', undefined, a)).data.revision, edited.revision)
    assert.equal((await request(path + '/replan/apply', 'POST', { proposal: proposal.id }, b)).status, 404)
    const applied = (await request(path + '/replan/apply', 'POST', { proposal: proposal.id }, a)).data
    assert.equal(applied.revision, edited.revision + 1)
    assert.deepEqual(applied.days[0].items[0], edited.days[0].items[0])
    const restored = (await request(path + '/restore', 'POST', { revision: applied.revision, version: edited.revision }, a)).data
    assert.deepEqual(restored.days, edited.days)
    await request('/favorites/seongsan', 'PUT', { enabled: true }, a)
    assert.deepEqual((await request('/favorites', 'GET', undefined, a)).data, ['seongsan'])
    assert.deepEqual((await request('/favorites', 'GET', undefined, b)).data, [])
    const link = (await request(path + '/share', 'POST', undefined, a)).data
    const publicData = (await request('/share/' + link.token)).data
    assert(!JSON.stringify(publicData).includes('SECRET NOTE'))
    assert(!JSON.stringify(publicData).includes('osulloc'))
    assert.equal((await request('/share/' + link.token + '/import', 'POST', { key: 'share-import' }, b)).status, 200)
    await request(path + '/share', 'DELETE', undefined, a)
    assert.equal((await request('/share/' + link.token)).status, 404)
    const fields = { title: 'Shared tour', description: 'Public plain text', tags: ['nature'], travelled: true,
      trip: saved.id, selected: [0], key: 'publish-test' }
    const post = (await request('/community', 'POST', fields, a)).data
    assert.equal((await request('/community', 'POST', fields, a)).data.id, post.id)
    const url = '/community/' + post.id
    const publicPost: PostDetail = (await request(url)).data
    assert(!JSON.stringify(publicPost).includes('SECRET NOTE'))
    assert.equal((await request(url, 'PATCH', fields, b)).status, 404)
    const session = crypto.randomUUID()
    await request(url + '/view', 'POST', { session }, a)
    await request(url + '/view', 'POST', { session }, a)
    for (let i = 0; i < 4; i++) await request(url + '/view', 'POST', { session: crypto.randomUUID() })
    const copy: Trip = (await request(url + '/import', 'POST', { key: 'import-one', session }, b)).data
    assert.equal(copy.sourcePost, post.id)
    assert.equal((await request('/trips/' + copy.id, 'PATCH', { ...copy, title: 'Different' }, b)).status, 200)
    assert.equal((await request(url)).data.title, post.title ?? 'Shared tour')
    const review = { satisfaction: 4, convenience: null, driving: null, pace: null, value: null,
      minutes: null, party: null, text: '<script>sample</script>', travelled: true }
    assert.equal((await request(url + '/reviews', 'PUT', { ...review, satisfaction: 6 }, b)).status, 400)
    assert.equal((await request(url + '/reviews', 'PUT', review, b)).status, 200)
    await request(url + '/reviews', 'PUT', { ...review, satisfaction: 3 }, b)
    assert.equal((await request(url)).data.rating, 3)
    assert.equal((await request(url)).data.reviewCount, 1)
    await Promise.all([request(url + '/like', 'PUT', { enabled: true }, b), request(url + '/like', 'PUT', { enabled: true }, b)])
    await request(url + '/save', 'PUT', { enabled: true }, b)
    await request(url + '/comments', 'POST', { id: 'comment-test', body: '<script>window.xss=1</script>' }, b)
    const detail: PostDetail = (await request(url)).data
    assert.equal(detail.likes, 1)
    assert.equal(detail.saves, 1)
    assert.equal(detail.comments[0].body, '<script>window.xss=1</script>')
    assert.equal((await request(url + '/comments/comment-test', 'DELETE', undefined, a)).status, 404)
    await request(url + '/comments/comment-test', 'DELETE', undefined, b)
    await request('/reports', 'POST', { post: post.id, reason: 'other' }, b)
    assert.equal((await request('/admin/analytics', 'GET', undefined, b)).status, 403)
    const metrics = (await request('/admin/analytics', 'GET', undefined, admin)).data
    assert.equal(metrics.totals.generated, 25)
    assert.equal(metrics.totals.saved.value, 12 / 25)
    assert.equal(metrics.totals.posts, 9)
    assert.equal(metrics.totals.imported.value, 1 / 5)
    const official = (await request('/admin/analytics?mode=official', 'GET', undefined, admin)).data
    assert.equal(official.totals.posts, 0)
    assert.equal(official.official.length, 0)
    const reports = (await request('/admin/reports', 'GET', undefined, admin)).data
    await request('/admin/reports/' + reports[0].id, 'PATCH', { action: 'hide', reason: 'Test review' }, admin)
    assert.equal((await request(url)).status, 404)
    await request('/admin/reports/' + reports[0].id, 'PATCH', { action: 'restore', reason: 'Reviewed again' }, admin)
    assert.equal((await request(url)).status, 200)
    for (let i = 0; i < 5; i++) {
      const logged = await request('/auth/signup', 'POST', { email: 'quality' + i + '@example.test', nickname: 'Quality ' + i, locale: 'ko', password: demoPassword })
      assert.equal(logged.status, 200)
      await request(url + '/reviews', 'PUT', { ...review, satisfaction: 5 }, logged.cookie.split(';')[0])
    }
    const score = store.quality(prefs).seongsan
    assert.equal(score.n, 6)
    assert(score.value > .8)
    const output = await request('/plans/generate', 'POST', { prefs: { ...prefs, required: ['seongsan'], from: null, stay: null }, title: 'Signals', key: 'signal' })
    assert(output.data.trip.days.flatMap((day: Trip['days'][number]) => day.items).some((item: Trip['days'][number]['items'][number]) =>
      item.place === 'seongsan' && item.reasons.includes('reviewSignal')))
    assert.equal((await request('/admin/audit', 'GET', undefined, admin)).data.length, 2)
    assert.equal((await request('/session', 'GET', undefined, a)).data.id, 'demo-a')
    const registered = await request('/auth/signup', 'POST', {
      email: 'delete-me@example.test', nickname: 'Delete me', locale: 'ja', password: demoPassword,
    })
    const personal = registered.cookie.split(';')[0]
    assert.equal(registered.status, 200)
    const privateTrip = (await request('/trips', 'POST', blank(defaultPrefs(), 'Account-scoped'), personal)).data
    const activeLink = (await request('/trips/' + privateTrip.id + '/share', 'POST', undefined, personal)).data
    assert.equal((await request('/account', 'DELETE', undefined, personal)).status, 200)
    assert.equal((await request('/session', 'GET', undefined, personal)).data, null)
    assert.equal((await request('/share/' + activeLink.token)).status, 404)
    assert.equal((await request('/admin/providers', 'GET', undefined, b)).status, 403)
  } finally {
    server.close()
    await once(server, 'close')
    root = ''
    store.db.close()
  }
})

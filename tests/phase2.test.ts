import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { Store, demoPassword, password } from '../src/server/store'
import { loadVerifiedData, verifiedSignals } from '../src/server/public-data'
import { configuration } from '../src/server/config'
import { buildApi } from '../src/server/api'
import { jejuGrid, kmaForecast, weatherRisk } from '../src/server/forecast'
import { defaultPrefs, type Place, type RoadLeg } from '../src/domain/model'
import { blank, byPlace, constraints, cost, generate, itemAt, replan, route, score, windowsFor } from '../src/domain/planning'

test('Railway requires its persistent database and selects the provided HTTPS domain', () => {
  const env = {
    APP_MODE: 'production',
    RAILWAY_ENVIRONMENT_ID: 'railway-test-environment',
    RAILWAY_PUBLIC_DOMAIN: 'jeju-on-test.up.railway.app',
    RAILWAY_VOLUME_MOUNT_PATH: '/var/lib/jeju-on',
  }
  assert.equal(configuration(env).origin, 'https://jeju-on-test.up.railway.app')
  assert.equal(configuration(env).database, '/var/lib/jeju-on/jeju.sqlite')
  assert.throws(() => configuration({ ...env, RAILWAY_VOLUME_MOUNT_PATH: undefined }), /persistent volume/)
  assert.throws(() => configuration({ ...env, APP_MODE: 'demo' }), /requires APP_MODE=production/)
  assert.throws(() => configuration({ ...env, APP_DB: '/tmp/jeju.sqlite' }), /Railway APP_DB/)
  assert.throws(() => configuration({ ...env, RAILWAY_PUBLIC_DOMAIN: undefined }), /HTTPS APP_ORIGIN/)
})

test('P01 — true data files retain origins, scope and comparative impact', () => {
  const store = new Store(':memory:')
  try {
    store.seed()
    loadVerifiedData(store)
    // Simulate an existing database with the previous import already complete.
    store.run("DELETE FROM stats WHERE json_extract(document,'$.series') = 'jeju-admissions-2025'")
    store.run("DELETE FROM sources WHERE id = 'jeju-admissions-2025'")
    loadVerifiedData(store)
    loadVerifiedData(store)
    const places = store.places()
    const verified = places.filter(place => place.state === 'verified')
    assert.equal(places.filter(place => place.state === 'demo').length, 46)
    const officialDir = new URL('../data/official/', import.meta.url)
    const supplement = JSON.parse(readFileSync(new URL('jeju-catalog-supplement.json', officialDir), 'utf8'))
    const originalIds = ['jeju-tourism.json', 'osm-jeju.json'].flatMap(file =>
      (JSON.parse(readFileSync(new URL(file, officialDir), 'utf8')) as Place[]).map(place => place.id))
    const ids = new Set(verified.map(place => place.id))
    assert.equal(originalIds.length, 312)
    assert(originalIds.every(id => ids.has(id)))
    assert.equal(verified.length, originalIds.length + supplement.additions.length)
    assert.equal(store.one('SELECT count(*) AS n FROM stats')?.n, 297 + 38)
    assert(verified.every(place => Boolean(place.rights && place.sourceId && place.updated)))
    assert.equal(new Set(verified.map(place => place.category)).size, 7)
    const seongsan = verified.find(place => place.names.ko === '성산일출봉')!
    const official = verifiedSignals(store, verified)
    const inputs = { ...defaultPrefs(), catalog: 'verified' as const, region: 'east' as const, required: [seongsan.id], interests: ['food' as const] }
    const before = score(seongsan, inputs, undefined, {})
    const after = score(seongsan, inputs, undefined, {}, official)
    assert.notEqual(after.score, before.score)
    assert.equal(after.official?.year, 2025)
    assert.equal(after.official?.visits, 662895)
    assert.equal(Object.keys(official).length, 21)
    assert(Object.values(official).every(signal => signal.year === 2025))
    assert(after.official?.source.includes('DT_113005_FILE2025'))
    assert(after.reasons.includes('officialSignal'))
    const result = generate(inputs, verified, {}, 'Official data', official)
    assert(result.trip.days.flatMap(day => day.items).some(item => item.evidence?.official?.year === 2025))
    assert.deepEqual(verifiedSignals(store, places.filter(place => place.state === 'demo')), {})
  } finally { store.db.close() }
})
test('P02 — weekday closures, split hours, cautious budget, and changed route cost', () => {
  const store = new Store(':memory:')
  try {
    loadVerifiedData(store)
    const reference = store.places().find(place => !place.island)!
    const closed: Place = { ...reference, id: 'closed', price: 0, hoursWeek: { Mo: [] } }
    const paid: Place = { ...reference, id: 'paid', price: 9000 }
    const free: Place = { ...reference, id: 'free', price: 0, minutes: 45, hoursWeek: { Mo: [['09:00', '09:30'], ['13:00', '18:00']] } }
    const start = '2026-12-07'
    const prefs = { ...defaultPrefs(), start, end: start, breaks: false, budget: 1000, from: null,
      include: ['admission' as const], catalog: 'verified' as const }
    const output = generate(prefs, [closed, paid, free])
    assert.deepEqual(windowsFor(closed, start), [])
    assert.equal(output.trip.days[0].items.length, 1)
    assert.equal(output.trip.days[0].items[0].place, 'free')
    assert.equal(output.trip.days[0].items[0].time, '13:00')
    assert(!cost(output.trip, byPlace([closed, paid, free])).over)
    assert(output.warnings.some(warning => warning.key === 'budgetLimited'))
    const trip = blank({ ...prefs, budget: null, include: ['transport'], mode: 'car' }, 'Edited trip')
    trip.days[0].items = [itemAt(free, 790), itemAt(paid, 880)]
    const map = byPlace([free, paid])
    const roads: RoadLeg[] = [{ from: free.id, to: paid.id, km: 15, minutes: 35, state: 'live', source: 'kakao', at: new Date().toISOString() }]
    assert.equal(route(trip.days[0], map, trip.prefs, roads)[0].minutes, 35)
    assert.equal(cost(trip, map, roads).total, 2700)
    trip.days[0].items.reverse()
    assert.equal(route(trip.days[0], map, trip.prefs, roads)[0].state, 'estimated')
    assert(constraints(trip, map).length)
  } finally { store.db.close() }
})
test('P03 — KMA forecast is keyed to KST and keeps out-of-range weather unknown', async () => {
  let calls = 0
  const forecast = kmaForecast('fixture', async input => {
    calls++
    const url = new URL(String(input))
    assert.equal(url.pathname.endsWith('/getVilageFcst'), true)
    assert.equal(url.searchParams.get('base_time'), '1700')
    assert.equal(url.searchParams.get('base_date'), '20261204')
    return Response.json({ response: { header: { resultCode: '00' }, body: { items: { item: [
      { category: 'PTY', fcstValue: '1', fcstDate: '20261204', fcstTime: '1900' },
      { category: 'WSD', fcstValue: '8.2', fcstDate: '20261204', fcstTime: '1900' },
    ] } } } })
  }, () => new Date('2026-12-04T08:40:00Z'))
  const place = { lat: 33.4996, lng: 126.5312 }
  assert.deepEqual(jejuGrid(place), { nx: 53, ny: 38 })
  const result = await forecast(place, '2026-12-04', '19:10')
  assert(result && weatherRisk(result))
  assert.equal(result.validAt, '2026-12-04T10:00:00.000Z')
  assert.equal(await forecast(place, '2026-12-10', '19:10'), null)
  assert.equal(calls, 1)
})
test('P04 — public signup, abuse controls and existing data after SQLite restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jeju-phase2-'))
  const database = join(dir, 'persistent.sqlite')
  const source = 'https://jeju.integration.example'
  assert.throws(() => configuration({ APP_MODE: 'production', APP_ORIGIN: source, APP_DB: '.runtime/demo.sqlite' }))
  const config = configuration({ APP_MODE: 'production', APP_ORIGIN: source, APP_DB: database })
  let store = new Store(database)
  let address: string
  let stop: () => Promise<void>
  async function open() {
    loadVerifiedData(store)
    const app = express()
    app.use('/api', buildApi(store, source, config))
    const server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening))
    })
    const listened = server.address()
    if (!listened || typeof listened === 'string') throw Error('No server address.')
    address = 'http://127.0.0.1:' + listened.port + '/api'
    stop = () => new Promise(resolve => server.close(() => resolve()))
  }
  async function client(path: string, method = 'GET', payload?: object, cookie?: string) {
    const response = await fetch(address + path, { method,
      headers: { 'X-Jeju-Request': '1', 'Content-Type': 'application/json', Origin: source, ...(cookie ? { Cookie: cookie } : {}) },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    })
    const body = await response.json()
    return { response, payload: body.data, code: body.error?.code }
  }
  const credentials = (name: string) => ({ email: name + '@integration.example', password: 'correct-horse-local-2026', nickname: 'Trip ' + name, locale: 'en' })
  const existing = credentials('existing')
  store.run("INSERT INTO users VALUES(?,?,?,?,'member',?,0)", 'existing-member', existing.email, password(existing.password), existing.nickname, existing.locale)
  await open()
  try {
    assert.equal((await client('/runtime')).payload.production, true)
    assert.equal((await client('/auth/login','POST',{ email: 'admin@example.test', password: demoPassword })).response.status, 401)
    const first = await client('/auth/login', 'POST', existing)
    assert.equal(first.payload.id, 'existing-member')
    const signup = (payload: object) => client('/auth/signup', 'POST', payload)
    const second = await signup({ ...credentials('second'), role: 'admin' })
    assert.equal(second.response.status, 200)
    assert.equal(second.payload.role, 'member')
    assert.equal((await signup({ ...credentials('weak'), password: '12345678901' })).response.status, 400)
    assert.equal((await signup({ ...credentials('long'), password: 'a'.repeat(129) })).response.status, 400)
    assert.equal((await signup({ ...credentials('invalid'), email: 'bad-address' })).response.status, 400)
    assert.equal((await signup({ ...credentials('fixture'), email: 'someone@example.test' })).response.status, 400)
    assert.equal((await signup({ ...existing, email: existing.email.toUpperCase(), password: 'different-test-password' })).response.status, 400)
    assert.equal((await client('/auth/login', 'POST', existing)).payload.id, 'existing-member')
    for (let attempt = 7; attempt <= 10; attempt++) {
      assert.equal((await signup({ ...credentials('invalid'), email: 'bad-address' })).response.status, 400)
    }
    const limited = await signup(credentials('limited'))
    assert.equal(limited.response.status, 429)
    assert.equal(limited.code, 'rateLimit')
    const cookie = (response: Response) => {
      const raw = response.headers.get('set-cookie') ?? ''
      assert.match(raw, /HttpOnly/)
      assert.match(raw, /Secure/)
      return raw.split(';')[0]
    }
    const a = cookie(first.response), b = cookie(second.response)
    const places = (await client('/places/catalog')).payload as Place[]
    assert(places.every(place => place.state === 'verified'))
    const place = places.find(place => !place.island)!
    const trip = blank({ ...defaultPrefs(), catalog: 'verified' }, 'Production trip')
    trip.days[0].items.push(itemAt(place, 600))
    assert.equal((await client('/trips', 'POST', trip, a)).response.status, 200)
    assert.equal((await client('/trips/' + trip.id, 'GET', undefined, b)).response.status, 404)
    const post = await client('/community','POST',{ title: 'Shared itinerary', description: 'Integration test', tags: ['nature'],
      travelled: true, trip: trip.id, selected: [0], key: 'test-publish' }, a)
    const postPath = '/community/' + post.payload.id
    assert.equal((await client(postPath + '/reviews','PUT',{
      satisfaction: 4, convenience: null, driving: null, pace: null, value: null, minutes: null, party: null, text: 'Verified beta test', travelled: true,
    }, b)).response.status, 200)
    assert.equal((await client('/admin/analytics', 'GET', undefined, b)).response.status, 403)
    await stop!()
    store.db.close()
    store = new Store(database)
    await open()
    assert.equal((await client('/trips/' + trip.id, 'GET', undefined, a)).payload.title, 'Production trip')
    assert.equal((await client(postPath)).payload.rating, 4)
    assert.equal((await client('/session', 'GET', undefined, b)).payload.role, 'member')
  } finally { await stop!(); store.db.close(); rmSync(dir, { recursive: true, force: true }) }
})
test('P05 — official weather affects only the checked stop and preserves fixed items', () => {
  const demo = new Store(':memory:')
  try {
    loadVerifiedData(demo)
    const places = demo.places()
    const outdoors = places.filter(place => place.setting === 'outdoor' && !place.island)
    const trip = blank({ ...defaultPrefs(), catalog: 'verified' }, 'Checked grid')
    const pinned = { ...itemAt(outdoors[0], 480), locked: true, visit: 'done' as const }
    const affected = itemAt(outdoors[1], 650)
    const unchecked = itemAt(outdoors[2], 850)
    trip.days[0].items = [pinned, affected, unchecked]
    const result = replan(trip, { trigger: 'rain', day: 0, delay: 30, now: null, place: null, weatherMode: 'official' }, places, {}, {}, outdoors[1].id)
    assert.deepEqual(result.trip.days[0].items[0], pinned)
    assert(!result.trip.days[0].items.some(item => item.id === affected.id))
  } finally { demo.db.close() }
})

test('P1 — lunch stays within its window and the June activity respects dates and published hours', () => {
  const store = new Store(':memory:')
  try {
    loadVerifiedData(store)
    const places = store.places()
    const hydrangeas = places.find(place => place.id === 'osm-node-4826763640')!
    const summit = places.find(place => place.state === 'verified' && place.names.ko === '성산일출봉')!
    assert.deepEqual(hydrangeas.activityMonths, [6])
    assert.equal(summit.visitInfo?.checked, '2026-12-04')
    assert.equal(summit.price, 5000)
    assert.equal(summit.parking, true)
    assert.deepEqual(windowsFor(summit, '2026-12-04'), [['06:00', '18:00']])
    assert.deepEqual(windowsFor(summit, '2026-12-07'), [])
    assert.deepEqual(windowsFor(summit, '2026-06-03'), [['04:30', '20:00']])
    const prefs = { ...defaultPrefs(), catalog: 'verified' as const, region: 'east' as const, required: [hydrangeas.id] }
    const june = generate({ ...prefs, start: '2026-06-03', end: '2026-06-05' }, places)
    const winter = generate({ ...prefs, start: '2026-12-04', end: '2026-12-06' }, places)
    assert(june.trip.days.some(day => day.items.some(item => item.place === hydrangeas.id && item.locked)))
    assert(!winter.trip.days.some(day => day.items.some(item => item.place === hydrangeas.id)))
    assert(winter.warnings.some(warning => warning.key === 'seasonUnavailable'))
    for (const result of [june, winter]) {
      const lunches = result.trip.days.flatMap(day => day.items.filter(item => item.kind === 'meal'))
      assert(lunches.length > 0)
      assert(lunches.every(item => item.time >= '11:30' && item.time <= '13:10'))
    }
    const early = generate({ ...prefs, start: '2026-12-04', end: '2026-12-04', required: [], deadline: '11:20' }, places)
    assert(early.warnings.some(warning => warning.key === 'mealWindowUnavailable'))
    assert(!early.trip.days.some(day => day.items.some(item => item.kind === 'meal')))
  } finally { store.db.close() }
})

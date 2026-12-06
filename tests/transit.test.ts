import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { blank, byPlace, itemAt, route } from '../src/domain/planning'
import { defaultPrefs, type RoadLeg } from '../src/domain/model'
import { buildApi } from '../src/server/api'
import { parseOdsay } from '../src/server/odsay-response'
import { loadVerifiedData } from '../src/server/public-data'
import { demoPassword, Store } from '../src/server/store'

const sample = { result: { searchType: 0, path: [{
  pathType: 2, info: { totalTime: 20, totalWalk: 200, totalDistance: 4300 },
  subPath: [
    { trafficType: 3, sectionTime: 1, distance: 65 },
    { trafficType: 2, sectionTime: 17, startName: '제주국제공항3', endName: '동문로터리·동문시장', lane: [{ busNo: 325 }] },
    { trafficType: 3, sectionTime: 2, distance: 135 },
  ],
}] } }

test('ODsay normalization keeps ordered bus and walking steps, rejects non-bus, malformed and error responses', () => {
  const details = parseOdsay(sample)!
  assert.equal(details.km, 4.3)
  assert.equal(details.minutes, 20)
  assert.equal(details.transit.walkingMinutes, 3)
  assert.equal(details.transit.transfers, 0)
  assert.deepEqual(details.transit.steps[1], { type: 'bus', board: '제주국제공항3', alight: '동문로터리·동문시장', buses: ['325'], minutes: 17 })
  const route = sample.result.path[0]
  assert.equal(parseOdsay({ result: { path: [{ ...route, subPath: [...route.subPath, route.subPath[1]] }] } })?.transit.transfers, 1)
  assert.equal(parseOdsay({ ...sample, error: [{ code: 500 }] }), null)
  assert.equal(parseOdsay({ result: { searchType: 1, path: [route] } }), null)
  assert.equal(parseOdsay({ result: { path: [{ ...route, subPath: [{ trafficType: 2, sectionTime: 10, startName: '출발' }] }] } }), null)
})

test('authenticated transit day returns live and unavailable legs selectively, and the planner estimates only missing legs', async t => {
  const previousKey = process.env.ODSAY_SERVER_API_KEY
  process.env.ODSAY_SERVER_API_KEY = 'local-probe-test-key'
  const store = new Store(':memory:')
  store.seed()
  loadVerifiedData(store)
  const realFetch = globalThis.fetch
  let upstream = 0
  t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
    if (!(args[0] instanceof URL) || args[0].hostname !== 'api.odsay.com') return realFetch(...args)
    upstream++
    assert.equal(args[0].searchParams.get('SearchType'), '0')
    assert.equal(args[0].searchParams.get('SearchPathType'), '2')
    assert.equal(args[0].searchParams.get('apiKey') === 'local-probe-test-key', true)
    return args[0].searchParams.get('SX') === '126.4934311'
      ? Response.json(sample)
      : Response.json({ error: [{ code: 500, message: '[ApiKeyAuthFailed] ApiKey authentication failed.' }] })
  })
  const app = express()
  app.use('/api', buildApi(store))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port + '/api'
  async function post(path: string, body: unknown, cookie = '') {
    return fetch(url + path, { method: 'POST', headers: {
      'X-Jeju-Request': '1', 'Content-Type': 'application/json', Cookie: cookie,
    }, body: JSON.stringify(body) })
  }
  try {
    const runtime = await fetch(url + '/runtime').then(response => response.json())
    assert.equal(runtime.data.transit, true)
    assert(!JSON.stringify(runtime).includes('local-probe-test-key'))
    const stops = ['jeju-airport-terminal', 'osm-way-1071173810', 'osm-node-330006952']
    assert.equal((await post('/routes/day', { mode: 'transit', stops })).status, 401)
    assert.equal(upstream, 0)
    const login = await post('/auth/login', { email: 'traveler@example.test', password: demoPassword })
    assert.equal(login.status, 200)
    const cookie = login.headers.get('set-cookie')!.split(';')[0]
    const response = await post('/routes/day', { mode: 'transit', stops }, cookie)
    assert.equal(response.status, 200)
    const { data } = await response.json() as { data: RoadLeg[] }
    assert.equal(upstream, 2)
    assert.deepEqual(data.map(leg => leg.state), ['live', 'unknown'])
    const prefs = { ...defaultPrefs(), mode: 'transit' as const, catalog: 'verified' as const, from: stops[0], to: stops[2] }
    const trip = blank(prefs, 'Bus test')
    const map = byPlace(store.places())
    trip.days[0].items = [itemAt(map.get(stops[1])!, 10 * 60)]
    const actual = route(trip.days[0], map, prefs, data)
    assert.equal(actual[0].minutes, 20)
    assert.equal(actual[0].transit?.walkingMinutes, 3)
    assert.equal(actual[1].state, 'estimated')
    assert(actual[1].minutes && actual[1].minutes > 0)
    assert.equal(actual[1].transit, undefined)
    // Backward-compatible car lookup and walking both leave ODsay unused.
    await post('/routes/day', { stops }, cookie)
    assert.equal((await post('/routes/day', { mode: 'walk', stops }, cookie)).status, 400)
    assert.equal(upstream, 2)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    store.db.close()
    if (previousKey === undefined) delete process.env.ODSAY_SERVER_API_KEY
    else process.env.ODSAY_SERVER_API_KEY = previousKey
  }
})

test('new transit plans use the reported 54 minutes and preserve a conflicting fixed arrival', async t => {
  const key = process.env.ODSAY_SERVER_API_KEY
  process.env.ODSAY_SERVER_API_KEY = 'local-timing-fixture'
  const store = new Store(':memory:')
  store.seed()
  const catalog = new Store(':memory:')
  loadVerifiedData(catalog)
  const from = { ...catalog.places().find(place => place.id === 'osm-node-330006952')!, minutes: 60, visitInfo: undefined, hours: null, hoursWeek: undefined }
  const to = { ...catalog.places().find(place => place.id === 'osm-node-2501640367')!, minutes: 45, visitInfo: undefined, hours: null, hoursWeek: undefined }
  catalog.db.close()
  store.upsertPlace(from)
  store.upsertPlace(to)
  let calls = 0
  let upstreamAvailable = true
  const realFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
    if (!(args[0] instanceof URL) || args[0].hostname !== 'api.odsay.com') return realFetch(...args)
    calls++
    assert.equal(args[0].searchParams.get('SX'), String(from.lng))
    assert.equal(args[0].searchParams.get('EX'), String(to.lng))
    if (!upstreamAvailable) return new Response(null, { status: 429 })
    return Response.json({ result: { searchType: 0, path: [{ pathType: 2, info: { totalTime: 54, totalWalk: 1900 },
      subPath: [
        { trafficType: 3, sectionTime: 15, distance: 700 },
        { trafficType: 2, sectionTime: 12, startName: '성산리입구', endName: '섭지코지', lane: [{ busNo: 295 }] },
        { trafficType: 3, sectionTime: 27, distance: 1200 },
      ],
    }] } })
  })
  const app = express()
  app.use('/api', buildApi(store))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address === 'object')
  const base = 'http://127.0.0.1:' + address.port + '/api'
  const post = (path: string, body: unknown, cookie = '') => fetch(base + path, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Jeju-Request': '1', Cookie: cookie }, body: JSON.stringify(body),
  })
  try {
    const login = await post('/auth/login', { email: 'traveler@example.test', password: demoPassword })
    assert.equal(login.status, 200)
    const cookie = login.headers.get('set-cookie')!.split(';')[0]
    const prefs = { ...defaultPrefs(), start: '2026-12-06', end: '2026-12-06', from: from.id,
      catalog: 'verified', mode: 'transit', breaks: false, required: [from.id], pace: 'relaxed' }
    const options = { prefs, title: 'Transit timing scenario', key: 'transit-timing' }
    const basic = (await (await post('/plans/generate', options)).json()).data
    assert.equal(calls, 0)
    assert.deepEqual(basic.trip.days[0].items.map((item: { time: string }) => item.time), ['09:00', '10:26'])
    const result = (await (await post('/plans/generate', options, cookie)).json()).data
    assert.equal(calls, 1)
    assert.deepEqual(result.trip.days[0].items.map((item: { time: string }) => item.time), ['09:00', '10:54'])
    assert.equal(result.trip.days[0].items[0].locked, true)
    assert(!result.warnings.some((warning: { key: string }) => warning.key === 'transitTimeConflict'))
    const locked = (await (await post('/plans/generate', { ...options, prefs: { ...prefs, required: [from.id, to.id] } }, cookie)).json()).data
    assert.equal(calls, 2)
    assert.deepEqual(locked.trip.days[0].items.map((item: { time: string }) => item.time), ['09:00', '10:26'])
    assert.equal(locked.trip.days[0].items[1].locked, true)
    assert(locked.warnings.some((warning: { key: string; place?: string; needed?: number; available?: number }) =>
      warning.key === 'transitLockedConflict' && warning.place === to.id && warning.needed === 54 && warning.available === 26))
    upstreamAvailable = false
    const fallback = (await (await post('/plans/generate', options, cookie)).json()).data
    assert.equal(calls, 3)
    assert.deepEqual(fallback.trip.days[0].items.map((item: { time: string }) => item.time), ['09:00', '10:26'])
    assert(!fallback.warnings.some((warning: { key: string }) => warning.key.startsWith('transit')))
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    store.db.close()
    if (key === undefined) delete process.env.ODSAY_SERVER_API_KEY
    else process.env.ODSAY_SERVER_API_KEY = key
  }
})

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

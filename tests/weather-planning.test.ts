import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { addDays, defaultPrefs, localDate, placeSchema, tripSchema } from '../src/domain/model'
import { blank, itemAt } from '../src/domain/planning'
import { fixturePlaces } from '../data/fixtures/places'
import { buildApi } from '../src/server/api'
import { jejuGrid, kmaForecast, type ForecastLookup } from '../src/server/forecast'
import { weatherSource } from '../src/server/providers'
import { demoPassword, Store } from '../src/server/store'
import { weatherPlan } from '../src/server/weather-plan'

const place = (id: string, ko: string, setting: 'outdoor' | 'indoor') => placeSchema.parse({
  ...fixturePlaces[0], id, names: { ko, en: ko, ja: ko }, setting, state: 'verified', minutes: 30, hidden: false,
  lat: 33.4996, lng: 126.5312, price: 0, season: null, hours: ['09:00', '18:00'],
  hoursWeek: undefined, visitInfo: undefined, activityMonths: undefined, island: false,
})
const outdoor = place('test-outdoor', '해안 산책', 'outdoor')
const indoor = place('test-indoor', '실내 전시', 'indoor')
const backup = place('test-alt', '실내 박물관', 'indoor')
const date = '2026-12-05'
const time = new Date(date + 'T06:00:00+09:00')
const draft = () => {
  const trip = blank({ ...defaultPrefs(), catalog: 'verified', start: date, end: addDays(date, 4), budget: 5000, include: ['admission'] }, 'Forecast trial', 'ai')
  trip.days[0].items = [itemAt(outdoor, 9 * 60 + 40), itemAt(null, 11 * 60 + 30, 'meal'), itemAt(indoor, 13 * 60)]
  trip.days[4].items = [itemAt(outdoor, 9 * 60 + 40)]
  return trip
}
test('new itinerary handles clear, rain, strong wind and absent hourly forecasts independently', async () => {
  const base = draft()
  const scenarios = ['clear', 'rain', 'wind', 'none'] as const
  for (const scenario of scenarios) {
    const asked: string[] = []
    const trip = await weatherPlan(base, [outdoor, indoor, backup], async (place, day, hour) => {
      asked.push(day + ' ' + hour)
      assert.deepEqual(jejuGrid(place), jejuGrid(outdoor))
      if (scenario === 'none') return null
      return { from: weatherSource, issuedAt: '2026-12-04T20:00:00Z', validAt: new Date(day + 'T' + hour + ':00+09:00').toISOString(),
        checkedAt: time.toISOString(), precipitation: scenario === 'rain' ? (hour === '10:00' || hour === '13:00' ? '1' : '0') : '0',
        wind: scenario === 'wind' && hour === '09:00' ? 13 : 3 }
    }, time)
    assert.deepEqual(trip.days[4], base.days[4])
    assert(asked.includes(date + ' 09:00') && asked.includes(date + ' 10:00'))
    assert(asked.every(value => value.startsWith(date)))
    const items = trip.days[0].items.map(item => item.place)
    if (scenario === 'clear') {
      assert.deepEqual(trip.days, base.days)
      assert.equal(trip.weatherChecks?.[0].risk, 'clear')
    } else if (scenario === 'rain') {
      assert.deepEqual(items, [backup.id, null, indoor.id])
      assert.equal(trip.weatherChecks?.[0].action, 'substituted')
      assert.equal(trip.weatherChecks?.[0].evidence.validAt, '2026-12-05T01:00:00.000Z')
    } else if (scenario === 'wind') {
      assert.deepEqual(items, [indoor.id, null, outdoor.id])
      assert.equal(trip.weatherChecks?.[0].action, 'rescheduled')
      assert.equal(trip.weatherChecks?.[0].result.time, '13:00')
      assert.equal(trip.weatherChecks?.[0].laterEvidence?.validAt, '2026-12-05T04:00:00.000Z')
    } else assert.equal(trip, base)
    assert(tripSchema.safeParse(trip).success)
  }
})

test('incomplete forecasts do not justify moving outdoors and locked stops or invalid alternatives stay intact', async () => {
  const lookup: ForecastLookup = async (_place, day, hour) =>
    hour === '13:00' ? null : { from: weatherSource, validAt: new Date(day + 'T' + hour + ':00+09:00').toISOString(),
      checkedAt: time.toISOString(), precipitation: '1' as const, wind: 2 }
  const unavailable = { ...backup, hours: ['16:00', '17:00'] as [string, string] }
  const base = draft()
  const unchanged = await weatherPlan(base, [outdoor, indoor, unavailable], lookup, time)
  assert.deepEqual(unchanged.days, base.days)
  assert.equal(unchanged.weatherChecks?.[0].action, 'kept')
  base.days[0].items[0].locked = true
  const checked = await weatherPlan(base, [outdoor, indoor, backup], lookup, time)
  assert.deepEqual(checked.days, base.days)
  assert.equal(checked.weatherChecks?.[0].action, 'protected')
  const beyond = blank({ ...defaultPrefs(), catalog: 'verified', start: addDays(date, 4), end: addDays(date, 4) }, 'Far ahead', 'ai')
  beyond.days[0].items.push(itemAt(outdoor, 11 * 60))
  assert.equal(await weatherPlan(beyond, [outdoor], async () => { throw Error('Forecast called outside range') }, time), beyond)
})

test('official replanning exercises KMA request parameters, compares without saving, and handles missing and fair forecasts', async () => {
  const day = addDays(localDate(), 1)
  const store = new Store(':memory:')
  store.seed()
  store.upsertPlace(outdoor)
  store.upsertPlace(indoor)
  const requests: URL[] = []
  let scenario: 'rain' | 'clear' | 'missing' = 'rain'
  let clock = new Date(localDate() + 'T06:00:00+09:00')
  const provider = kmaForecast('test-key', async input => {
    const url = new URL(String(input))
    requests.push(url)
    if (scenario === 'missing') return new Response('', { status: 429 })
    return Response.json({ response: { header: { resultCode: '00' }, body: { items: { item: [
      { category: 'PTY', fcstValue: scenario === 'rain' ? '1' : '0', fcstDate: day.replaceAll('-', ''), fcstTime: '0900' },
      { category: 'WSD', fcstValue: '4', fcstDate: day.replaceAll('-', ''), fcstTime: '0900' },
    ] } } } })
  }, () => clock)
  const app = express()
  app.use('/api', buildApi(store, undefined, { production: false, trustProxy: 0 }, provider))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address === 'object')
  const root = 'http://127.0.0.1:' + address.port + '/api'
  async function post(path: string, body: unknown, cookie?: string) {
    return fetch(root + path, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-Jeju-Request': '1', ...(cookie ? { Cookie: cookie } : {}),
    }, body: JSON.stringify(body) })
  }
  try {
    const login = await post('/auth/login', { email: 'traveler@example.test', password: demoPassword })
    assert.equal(login.status, 200)
    const cookie = login.headers.get('set-cookie')!.split(';')[0]
    const trip = blank({ ...defaultPrefs(), catalog: 'verified', start: day, end: day, breaks: false }, 'Weather check')
    trip.days[0].items = [itemAt(outdoor, 9 * 60)]
    const saved = store.putTrip(trip, 'demo-a')
    const url = '/trips/' + saved.id + '/replan'
    const input = { trigger: 'rain', weatherMode: 'official', day: 0, place: null, now: null, delay: 30 }
    const proposal = await post(url, input, cookie)
    assert.equal(proposal.status, 200)
    const data = (await proposal.json()).data
    assert.equal(data.weather.issuedAt, new Date(localDate() + 'T05:00:00+09:00').toISOString())
    assert.equal(data.weather.precipitation, '1')
    assert.equal(data.trip.days[0].items[0].place, indoor.id)
    assert.equal(requests.length, 1)
    assert.equal(requests[0].pathname.split('/').at(-1), 'getVilageFcst')
    assert.equal(requests[0].searchParams.get('nx'), '53')
    assert.equal(requests[0].searchParams.get('ny'), '38')
    assert.equal(requests[0].searchParams.get('base_time'), '0500')
    assert.deepEqual(store.trip(saved.id, 'demo-a'), saved)

    const generated = await post('/plans/generate', { prefs: { ...trip.prefs, required: [outdoor.id] }, title: 'New draft', key: 'new-weather' })
    assert.equal(generated.status, 200)
    const output = (await generated.json()).data.trip
    assert.equal(output.weatherChecks[0].action, 'protected')
    assert.equal(output.weatherChecks[0].risk, 'rain')
    assert.equal(output.weatherChecks[0].evidence.issuedAt, data.weather.issuedAt)
    assert.equal(requests.length, 1)

    scenario = 'clear'
    clock = new Date(localDate() + 'T09:00:00+09:00')
    assert.equal((await post(url, input, cookie)).status, 422)
    scenario = 'missing'
    clock = new Date(localDate() + 'T12:00:00+09:00')
    const unavailable = await post(url, input, cookie)
    assert.equal(unavailable.status, 503)
    assert.equal((await unavailable.json()).error.code, 'weatherUnavailable')
    assert.deepEqual(store.trip(saved.id, 'demo-a'), saved)
    assert.equal(requests.length, 3)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    store.db.close()
  }
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixturePlaces } from '../data/fixtures/places'
import { dictionaryComplete } from '../src/app/i18n'
import { addDays, defaultPrefs, localDate, preferencesSchema, tripSchema, type ReplanInput, type RoadLeg } from '../src/domain/model'
import { adjustedRating, blank, byPlace, constraints, cost, diningOptions, fitDayTimes, generate, itemAt, leg, replan, reviseGeneratedTrip, score, snapshot } from '../src/domain/planning'
import { kakaoDirections, requestJson } from '../src/server/providers'

const map = byPlace(fixturePlaces)
const first = map.get('seongsan')!
const second = map.get('bijarim')!

test('dining choices fit the schedule, catalog and recorded operating hours', () => {
  const day = '2027-01-04'
  const trip = blank({ ...defaultPrefs(), start: day, end: day, from: first.id, to: first.id, deadline: '16:00' }, 'Dining choices')
  const meal = itemAt(null, 12 * 60, 'meal')
  const stop = { ...itemAt(first, 13 * 60 + 30), duration: 40, locked: true }
  trip.days[0].items = [{ ...itemAt(first, 11 * 60), duration: 50 }, meal, stop]
  const restaurant = { ...first, id: 'lunch', category: 'restaurant' as const, hours: ['12:15', '14:00'] as [string, string] }
  const cafe = { ...first, id: 'cafe', category: 'cafe' as const, hours: ['14:30', '17:00'] as [string, string], minutes: 30 }
  const choices = byPlace([first, restaurant, cafe, { ...restaurant, id: 'closed', hoursWeek: { Mo: [] } },
    { ...restaurant, id: 'unknown', hours: null }, { ...restaurant, id: 'far', lat: 33.25, lng: 126.3 },
    { ...restaurant, id: 'wrong-catalog', state: 'verified' }])
  assert.deepEqual(diningOptions(trip, 0, choices, 'restaurant', meal.id).map(({ place, time }) => [place.id, time]), [['lunch', 735]])
  assert.deepEqual(diningOptions(trip, 0, choices, 'cafe').map(({ place, time }) => [place.id, time]), [['cafe', 870]])
  trip.prefs.deadline = '15:04'
  assert.deepEqual(diningOptions(trip, 0, choices, 'cafe'), [])
  assert.deepEqual(diningOptions(trip, 0, choices, 'restaurant', 'other-day-meal'), [])
})

test('T02/T03/T04/T05 — candidates, transport, budget and incompatible required places', () => {
  const east = { ...defaultPrefs(), region: 'east' as const, budget: 1, required: ['udo', 'seongsan'] }
  const { trip, warnings } = generate(east, fixturePlaces)
  assert.equal(trip.days.length, 3)
  assert(trip.days.flatMap(day => day.items).some(item => item.place === 'seongsan' && item.locked))
  assert(!trip.days.flatMap(day => day.items).some(item => item.place === 'udo'))
  assert(warnings.some(warning => warning.key === 'requiredConflict' && warning.place === 'udo'))
  assert(constraints(trip, map).some(warning => warning.key === 'budgetConflict'))
  const west = generate({ ...defaultPrefs(), region: 'west', interests: ['indoor'], mode: 'transit', party: 'family' }, fixturePlaces).trip
  assert.notDeepEqual(west.days[0].items.map(item => item.place), trip.days[0].items.map(item => item.place))
  assert(west.days[0].items.some(item => item.place && map.get(item.place)?.region === 'west'))
  assert.notEqual(leg(first, second, 'car').minutes, leg(first, second, 'transit').minutes)
  assert.equal(leg(first, map.get('udo'), 'transit').minutes, null)
  assert.equal(generate({ ...east, required: [], deadline: '09:10' }, fixturePlaces).trip.days.flatMap(day => day.items).length, 0)
  assert(tripSchema.safeParse(trip).success)
})

test('result redesign preserves visit records and pinned stops but can remove a required stop', () => {
  const prefs = { ...defaultPrefs(), region: 'east' as const, required: [first.id], breaks: false }
  const before = blank(prefs, 'test', 'ai')
  const removed = { ...itemAt(first, 600), locked: true }
  const completed = { ...itemAt(second, 610), visit: 'done' as const, note: 'visited', actual: 35 }
  const pinned = { ...itemAt(map.get('seopji')!, 900), locked: true, note: 'reservation' }
  before.days[0].items = [removed, pinned]
  before.days[1].items = [completed]
  before.revision = 2
  const request = { ...prefs, exclude: [first.id], required: [] }
  const generated = generate(request, fixturePlaces).trip
  const revised = reviseGeneratedTrip(before, generated, map)
  assert.equal(revised.id, before.id)
  assert.equal(revised.revision, 2)
  assert.deepEqual(revised.days[0].items.find(item => item.id === pinned.id), pinned)
  assert.deepEqual(revised.days[1].items.find(item => item.id === completed.id), completed)
  const visits = revised.days.flatMap(day => day.items)
  assert.equal(visits.filter(item => item.place === completed.place).length, 1)
  assert(!visits.some(item => item.place === removed.place))
  assert(before.days[0].items.includes(removed))
  assert(tripSchema.safeParse(revised).success)
})

test('T04/T10 — costs distinguish unknown from free, track group and per-person budgets', () => {
  const prefs = { ...defaultPrefs(), size: 3, include: ['admission'] as const }
  const trip = blank({ ...prefs, include: [...prefs.include] }, 'test')
  trip.days[0].items = [itemAt(first, 600), itemAt(map.get('yongmeori')!, 680), itemAt(map.get('seopji')!, 745)]
  assert.equal(cost(trip, map).total, 15000)
  assert.equal(cost(trip, map).perPerson, 5000)
  assert.equal(cost(trip, map).unknown, 1)
  trip.prefs = { ...trip.prefs, budget: 6000, budgetScope: 'person' }
  assert.equal(cost(trip, map).over, false)
  trip.prefs.budgetScope = 'group'
  assert.equal(cost(trip, map).over, true)
})

test('T11/T13/T16 — protected items and five replan triggers; original stays intact', () => {
  const prefs = { ...defaultPrefs(), region: 'east' as const, breaks: false }
  const trip = blank(prefs, 'test')
  trip.days[0].items = [
    { ...itemAt(first, 550), visit: 'done' }, itemAt(second, 680),
    { ...itemAt(map.get('woljeong')!, 840), locked: true },
  ]
  const old = structuredClone(trip)
  const input: ReplanInput = { trigger: 'rain', delay: 30, place: null, day: 0, now: null }
  for (const trigger of ['rain', 'crowd', 'delay', 'closure', 'fatigue'] as const) {
    const changed = replan(trip, { ...input, trigger, place: second.id }, fixturePlaces)
    assert.deepEqual(changed.trip.days[0].items.find(item => item.id === old.days[0].items[0].id), old.days[0].items[0])
    assert.deepEqual(changed.trip.days[0].items.find(item => item.id === old.days[0].items[2].id), old.days[0].items[2])
    assert.notDeepEqual(changed.trip.days[0].items, trip.days[0].items, trigger)
    assert.deepEqual(trip, old)
  }
  const changed = replan(trip, { ...input, preferences: { ...prefs, region: 'west', mode: 'transit', budget: 20000, interests: ['indoor'], end: prefs.start } }, fixturePlaces)
  assert.equal(changed.trip.days.length, 1)
  assert.equal(changed.trip.prefs.mode, 'transit')
  assert.equal(changed.trip.prefs.budget, 20000)
  assert.deepEqual(changed.trip.days[0].items.find(item => item.id === old.days[0].items[0].id), old.days[0].items[0])
  assert(tripSchema.safeParse(changed.trip).success)
})

test('T20/T22/T25 — snapshot allowlist, language coverage, sample adjustment and date boundaries', () => {
  const prefs = { ...defaultPrefs(), from: 'seongsan', to: 'hyeopjae', stay: 'bijarim' }
  const trip = blank(prefs, 'sample')
  trip.days[0].items = [{ ...itemAt(first, 600), note: 'private-note' }]
  const publicTrip = snapshot(trip, map)
  assert.deepEqual(Object.keys(publicTrip.days[0][0]).sort(), ['duration', 'kind', 'place', 'time'])
  assert(!JSON.stringify(publicTrip).includes('private-note'))
  assert(!JSON.stringify(publicTrip).includes('hyeopjae'))
  assert(adjustedRating(5, 1) < adjustedRating(25, 5))
  assert(score(first, prefs, second, { seongsan: { value: .85, n: 5 } }).reasons.includes('reviewSignal'))
  assert(dictionaryComplete())
  assert.equal(localDate(new Date('2026-12-03T15:01:00Z')), '2026-12-04')
  assert.equal(addDays('2028-02-28', 1), '2028-02-29')
  assert(!preferencesSchema.safeParse({ ...prefs, start: '2026-02-30' }).success)
})

test('T23/T26 — timeout and 429 remain unknown; live route parses documented units', async () => {
  const input = { from: first, to: second, mode: 'car' } as const
  const tooMany = kakaoDirections('test-only', async () => new Response('', { status: 429 }))
  const failed = await tooMany(input)
  assert.equal(failed.state, 'unknown')
  assert.equal(failed.reason, 'rateLimit')
  assert.equal(failed.data, null)
  const timeout = await requestJson(new URL('https://example.test'), {}, async () => { throw new DOMException('test', 'TimeoutError') })
  assert.equal(timeout.error, 'timeout')
  const fake = kakaoDirections('test-only', async () => Response.json({ routes: [{ summary: { distance: 10000, duration: 900 },
    sections: [{ roads: [{ vertexes: [126.8, 33.4, 126.9, 33.5] }] }] }] }))
  assert.equal((await fake(input)).data?.minutes, 15)
  assert.equal((await fake({ ...input, mode: 'transit' })).state, 'unknown')
})

test('T23 — KMA observation and cache preserve data provenance and freshness', async () => {
  const { cachedProvider, kmaObservations } = await import('../src/server/providers')
  const now = () => new Date('2026-12-04T09:55:00Z')
  let calls = 0
  const kma = kmaObservations('test-only', async url => {
    calls++
    assert.equal(String(url).includes('base_time=1800'), true)
    return Response.json({ response: { header: { resultCode: '00' }, body: { items: { item: [
      { category: 'T1H', obsrValue: '11.2', baseDate: '20261204', baseTime: '1800' },
      { category: 'WSD', obsrValue: '5', baseDate: '20261204', baseTime: '1800' },
    ] } } } })
  }, now)
  const provider = cachedProvider(kma, 60000)
  const grid = { nx: 53, ny: 38 }
  const [first, same] = await Promise.all([provider(grid), provider(grid)])
  assert.equal(first.state, 'live')
  assert.equal(first.data?.temperature, 11.2)
  assert.equal(first.data?.observed, '2026-12-04T09:00:00.000Z')
  assert.equal(first.data?.precipitation, null)
  assert.deepEqual(same, first)
  assert.equal((await provider(grid)).state, 'cached')
  assert.equal(calls, 1)
})

test('past visits retain their recommendation signal and this-trip exclusions remove candidates', () => {
  const prefs = { ...defaultPrefs(), required: [first.id] }
  const past = { ...prefs, visited: [first.id] }
  const prior = score(first, past, undefined, {})
  assert.equal(prior.signals.diversity, 0)
  assert(!prior.reasons.includes('newPlace'))
  assert(prior.score < score(first, prefs, undefined, {}).score)
  assert(generate(past, fixturePlaces).trip.days.some(day => day.items.some(item => item.place === first.id)))
  const excluded = generate({ ...past, required: [], exclude: [first.id] }, fixturePlaces)
  assert(excluded.trip.days.every(day => day.items.every(item => item.place !== first.id)))
})


test('fitting a road leg shifts new AI visit times without changing fixed stops, hours or the arrival deadline', () => {
  const prefs = { ...defaultPrefs(), from: null, to: null, stay: null, required: [second.id] }
  const trip = blank(prefs, 'Road legs', 'ai')
  const start = { ...itemAt(first, 600), duration: 60 }
  const stop = { ...itemAt(second, 679), duration: 30, locked: true }
  const day = { ...trip.days[0], items: [start, stop] }
  const catalog = byPlace([{ ...first, hours: null, hoursWeek: undefined }, { ...second, hours: ['09:00', '16:00'], hoursWeek: undefined }])
  const roads: RoadLeg[] = [{ from: first.id, to: second.id, minutes: 24, km: 16, state: 'live', at: null, source: '' }]
  assert.equal(fitDayTimes(day, prefs, catalog, roads), day)
  const updated = fitDayTimes(day, prefs, catalog, roads, true)
  assert.deepEqual(updated.items, [start, { ...stop, time: '11:24' }])
  assert(!constraints({ ...trip, days: [updated] }, catalog, roads).some(warning => warning.key === 'overlap'))
  const returnRoad: RoadLeg = { ...roads[0], from: second.id, to: first.id, minutes: 25 }
  assert.equal(fitDayTimes(day, { ...prefs, to: first.id, deadline: '12:10' }, catalog, [...roads, returnRoad], true), day)
  catalog.set(second.id, { ...catalog.get(second.id)!, hours: ['09:00', '11:50'] })
  assert.equal(fitDayTimes(day, prefs, catalog, roads, true), day)
})

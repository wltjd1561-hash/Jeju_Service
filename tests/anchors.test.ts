import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixturePlaces } from '../data/fixtures/places'
import { dayAnchors, dayDeadline, privateDepartureId, privatePickupId, privateStayId, resolvedAnchor } from '../src/domain/anchors'
import { anchorReferenceSchema, defaultPrefs, type Preferences } from '../src/domain/model'
import { blank, byPlace, constraints, generate, itemAt, route, snapshot, totals } from '../src/domain/planning'
import { anchorProvider } from '../src/server/anchor-search'

test('daily anchors handle one-day and optional locations while retaining legacy routing', () => {
  const prefs = {
    ...defaultPrefs(), dailyAnchors: true, from: 'anchor-jeju-airport', to: 'anchor-jeju-coastal', arrivalBy: '14:00',
    lodging: { query: '시연 주소 12', method: 'address' },
  } satisfies Preferences
  const trip = blank(prefs, 'Anchors')
  const [first, middle, last] = trip.days
  assert.deepEqual(dayAnchors(first.date, prefs), { from: prefs.from, to: privateStayId })
  assert.deepEqual(dayAnchors(middle.date, prefs), { from: privateStayId, to: privateStayId })
  assert.deepEqual(dayAnchors(last.date, prefs), { from: privateStayId, to: prefs.to })
  assert.equal(dayDeadline(last.date, prefs), 840)
  assert.equal(dayDeadline(first.date, prefs), 1080)
  assert.deepEqual(dayAnchors(first.date, { ...prefs, end: first.date }), { from: prefs.from, to: prefs.to })
  assert.deepEqual(dayAnchors(last.date, { ...prefs, lodging: undefined }), { from: null, to: prefs.to })
  assert.deepEqual(dayAnchors(first.date, { ...prefs, lodging: undefined, to: null }), { from: prefs.from, to: null })
  assert.deepEqual(dayAnchors(first.date, { ...prefs, lodging: undefined, from: null }), { from: null, to: null })
  assert.deepEqual(dayAnchors(middle.date, { ...prefs, dailyAnchors: undefined, stay: 'seongsan' }), { from: prefs.from, to: prefs.to })

  const lodging = resolvedAnchor(privateStayId, { name: 'Demo', address: 'Demo address', lat: 33.25, lng: 126.56, source: 'demo', method: 'address' })
  const map = byPlace([...fixturePlaces, lodging])
  for (const entry of trip.days) entry.items = [itemAt(fixturePlaces[0], 720)]
  const legs = trip.days.map(entry => route(entry, map, prefs))
  assert.equal(legs[0][0].from, prefs.from)
  assert.equal(legs[1][0].from, privateStayId)
  assert.equal(legs[2].at(-1)?.to, prefs.to)
  assert(totals(trip, map).km > 0)
  last.items[0].time = '13:55'
  assert(constraints(trip, map).some(warning => warning.key === 'deadlineConflict' && warning.place === last.items[0].place))
  const planned = generate(prefs, [...fixturePlaces, lodging]).trip
  assert(planned.days.flatMap(day => day.items).every(item => !item.place?.startsWith('private-') && !item.place?.startsWith('anchor-')))
})

test('Kakao request uses documented methods, guardrails and discards a saved provider ID and resolves only independent addresses', async () => {
  const calls: URL[] = []
  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    calls.push(url)
    assert.equal(new Headers(init?.headers).get('Authorization'), 'KakaoAK test-key')
    assert.equal(init?.cache, 'no-store')
    const base = { address_name: '제주특별자치도 서귀포시 검증동', x: '126.56', y: '33.25' }
    return Response.json({ documents: url.pathname.includes('/address')
      ? [{ ...base, road_address: { address_name: '서귀포시 검증길 12', building_name: '모의 숙소' } }]
      : [{ ...base, place_name: '모의 호텔', id: '35', road_address_name: '서귀포시 검증길 12' },
        { ...base, place_name: '외부 지역', id: '36', y: '37.5' }] })
  }
  const provider = anchorProvider('test-key', false, mockFetch)
  const address = await provider.search({ query: '서귀포시 검증길 12', scope: 'lodging' })
  assert.equal(address?.[0].name, '모의 숙소')
  assert.equal(calls[0].hostname, 'dapi.kakao.com')
  assert.equal(calls[0].searchParams.get('analyze_type'), 'exact')
  const hotels = await provider.search({ query: '모의 호텔', scope: 'lodging' })
  assert.equal(hotels?.length, 1)
  assert.equal(hotels?.[0].placeId, '35')
  assert.equal(calls[1].searchParams.get('category_group_code'), 'AD5')
  assert.equal(calls[1].searchParams.get('query'), '모의 호텔')
  assert.equal(calls[1].searchParams.get('rect'), '126.1,33.1,127.05,33.62')
  assert.equal(calls[0].searchParams.has('rect'), false)
  const legacy = anchorReferenceSchema.parse({ query: '모의 호텔', method: 'keyword', placeId: '35' })
  assert.deepEqual(legacy, { query: '모의 호텔', method: 'keyword' })
  assert.equal(await provider.resolve(legacy, 'lodging'), undefined)
  assert.equal(calls.length, 2)
  assert.equal((await provider.resolve({ query: '서귀포시 검증길 12', method: 'address' }, 'lodging'))?.address, '서귀포시 검증길 12')
})

test('lodging falls back to the regional keyword only after an empty local search', async () => {
  const calls: string[] = []
  const provider = anchorProvider('test-key', false, async input => {
    const term = new URL(String(input)).searchParams.get('query')!
    calls.push(term)
    if (term === '오류 호텔') return new Response('', { status: 429 })
    return Response.json({ documents: term === '제주 모의 호텔' ? [{
      address_name: '제주특별자치도 서귀포시 검증동', x: '126.56', y: '33.25',
      id: '42', place_name: '모의 호텔',
    }] : [] })
  })
  assert.equal((await provider.search({ query: '모의 호텔', scope: 'lodging' }))?.[0].placeId, '42')
  assert.equal(await provider.search({ query: '오류 호텔', scope: 'lodging' }), null)
  assert.deepEqual(calls, ['모의 호텔', '제주 모의 호텔', '오류 호텔'])
})


test('first-day addresses reserve rental pickup and the fixed hotel check-in without exposing them in a snapshot', async () => {
  const provider = anchorProvider(undefined, true)
  const address = (query: string) => ({ query, method: 'address' as const })
  const prefs: Preferences = { ...defaultPrefs(), dailyAnchors: true, budget: null, region: 'south', checkInAt: '15:00',
    departurePoint: address('제주시 예시출발길 8'), pickupPoint: address('제주시 예시공항길 12'), lodging: address('서귀포시 예시마을길 17') }
  const departure = resolvedAnchor(privateDepartureId, (await provider.resolve(prefs.departurePoint!, 'departure'))!)
  const pickup = resolvedAnchor(privatePickupId, (await provider.resolve(prefs.pickupPoint!, 'pickup'))!)
  const stay = resolvedAnchor(privateStayId, (await provider.resolve(prefs.lodging!, 'lodging'))!)
  const places = [...fixturePlaces, departure, pickup, stay]
  const map = byPlace(places)
  const { trip } = generate(prefs, places)
  const [day, next] = trip.days
  assert.equal(day.items[0].place, privatePickupId)
  assert.equal(day.items[0].duration, 30)
  assert.equal(day.items.find(item => item.place === privateStayId)?.time, '15:00')
  assert.equal(day.items.find(item => item.place === privateStayId)?.locked, true)
  assert.equal(dayAnchors(next.date, prefs).from, privateStayId)
  const firstLeg = route(day, map, prefs)[0]
  assert.equal(dayAnchors(day.date, prefs).from, privatePickupId)
  assert.equal(dayAnchors(day.date, { ...prefs, pickupPoint: undefined }).from, privateDepartureId)
  assert.equal(firstLeg.from, privatePickupId)
  assert.equal(firstLeg.to, privatePickupId)
  assert.equal(firstLeg.minutes, 0)
  assert.equal(day.items[0].time, '09:00')
  assert(!constraints(trip, map).some(({ key }) => key === 'overlap' || key === 'deadlineConflict'))
  const publicTrip = JSON.stringify(snapshot(trip, map))
  assert(!/private-|예시출발길|예시공항길|예시마을길/.test(publicTrip))
})

test('an early check-in leaves room for later visits and automatic pauses do not become the last stop', () => {
  const stay = resolvedAnchor(privateStayId, { name: 'Hotel', address: 'Jeju 12', lat: 33.25, lng: 126.56, source: 'demo', method: 'address' })
  const places = [stay, ...Array.from({ length: 4 }, (_, i) => ({
    ...fixturePlaces[0], id: 'local-' + i, lat: stay.lat + i * 0.001, lng: stay.lng,
    region: 'south' as const, island: false, hidden: false, minutes: 30,
    hours: ['12:30', '18:00'] as [string, string], hoursWeek: undefined,
    visitInfo: undefined, operationEvidence: undefined, activityMonths: undefined,
  }))]
  const prefs: Preferences = { ...defaultPrefs(), start: '2026-12-14', end: '2026-12-14', region: 'south',
    dailyAnchors: true, lodging: { method: 'address', query: 'Jeju 12' }, checkInAt: '13:00' }
  const result = generate(prefs, places).trip
  const items = result.days[0].items
  const checkIn = items.findIndex(item => item.place === privateStayId)
  assert(checkIn >= 0)
  assert.equal(items[checkIn].time, '13:00')
  assert(items.slice(checkIn + 1).some(item => item.kind === 'place' && item.time >= '13:20'))
  assert.equal(items.at(-1)?.kind, 'place')
  assert(!constraints(result, byPlace(places)).some(warning => ['overlap', 'deadlineConflict', 'hoursConflict'].includes(warning.key)))

  const withoutCheckIn = generate({ ...prefs, checkInAt: undefined }, places).trip
  const stops = withoutCheckIn.days[0].items
  assert(stops.some(item => item.kind === 'meal'))
  assert.equal(stops.at(-1)?.kind, 'place')
  assert(stops.filter(item => item.kind === 'place').length > 3)
})

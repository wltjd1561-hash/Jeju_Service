import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { defaultPrefs, type Place, placeSchema } from '../src/domain/model'
import { blank, constraints, cost, generate, itemAt, windowsFor } from '../src/domain/planning'
import { loadVerifiedData } from '../src/server/public-data'
import { Store } from '../src/server/store'

const official = new URL('../data/official/', import.meta.url)
const read = (name: string) => JSON.parse(readFileSync(new URL(name, official), 'utf8'))
const baseline = ['jeju-tourism.json', 'osm-jeju.json'].flatMap(file => read(file).map((row: unknown) => placeSchema.parse(row))) as Place[]

test('catalog startup supplements an existing database and preserves a stored trip, favorite and local fields', () => {
  const store = new Store(':memory:')
  try {
    store.seed()
    for (const place of baseline) store.upsertPlace(place)
    for (const id of ['catalog-2026-12-v2', 'catalog-visit-2026-12-04'])
      store.run('INSERT INTO sources VALUES(?,?)', id, '{}')

    const original = baseline.find(place => place.id === 'jto-3221')!
    const owner = String(store.one('SELECT id FROM users LIMIT 1')?.id)
    const custom = { ...original, hoursWeek: { Mo: [['10:00', '14:00'] as [string, string]] }, price: 500 }
    store.upsertPlace(custom)
    const museumWithLocalAddress = baseline.find(place => place.id === 'osm-way-375168060')!
    store.upsertPlace({ ...museumWithLocalAddress, address: '관리자 주소' })
    const garden = baseline.find(place => place.id === 'osm-way-1075451809')!
    store.upsertPlace({ ...garden, address: ' ' })
    store.run('INSERT INTO favorites VALUES(?,?)', owner, original.id)
    const trip = blank({ ...defaultPrefs(), catalog: 'verified', required: [original.id] }, 'Saved Jeju trip')
    trip.days[0].items.push(itemAt(original, 12 * 60))
    const document = JSON.stringify(trip)
    store.run('INSERT INTO trips VALUES(?,?,?,?)', trip.id, owner, trip.revision, document)
    loadVerifiedData(store)
    loadVerifiedData(store)

    const current = new Map(store.places().map(place => [place.id, place]))
    assert(baseline.every(place => current.has(place.id)))
    assert.equal(store.one('SELECT document FROM trips WHERE id=?', trip.id)?.document, document)
    assert.equal(store.one('SELECT place FROM favorites WHERE user_id=?', owner)?.place, original.id)
    const updated = current.get(original.id)!
    assert.equal(updated.price, 500)
    assert.equal(updated.admissionInfo, undefined)
    assert.deepEqual(updated.hoursWeek?.Mo, [['10:00', '14:00']])
    assert.equal(updated.catalogFacts?.find(fact => fact.provider === 'visitjeju')?.facilities?.accessibleElevator, false)
    assert.equal(updated.accessible, original.accessible)
    assert.equal(current.get(museumWithLocalAddress.id)?.address, '관리자 주소')
    assert.equal(current.get(museumWithLocalAddress.id)?.locationSource, undefined)
    assert.equal(current.get(garden.id)?.address, '제주특별자치도 제주시 구좌읍 금백조로 930')
    assert.equal(store.one("SELECT count(*) AS n FROM sources WHERE id LIKE 'catalog-supplement-%'")?.n, 1)
    assert.equal(store.all('PRAGMA foreign_key_check').length, 0)
  } finally { store.db.close() }
})

test('verified admission fees enter the estimate without turning missing fees into free admission', () => {
  const store = new Store(':memory:')
  try {
    loadVerifiedData(store)
    const places = new Map(store.places(false).filter(place => place.state === 'verified').map(place => [place.id, place]))
    const paid = places.get('osm-way-290489123')!
    const free = places.get('osm-way-375190745')!
    const missing = places.get('osm-way-375882010')!
    assert.equal(places.size, 354)
    assert.equal([...places.values()].filter(place => place.admissionInfo).length, 12)
    assert.equal(paid.price, 18000)
    assert.equal(paid.admissionInfo?.child, 11000)
    assert.equal(paid.admissionInfo?.source, 'https://kr.artemuseum.com/jeju')
    assert.equal(places.get('jto-741')?.operationEvidence?.closure, '연중무휴')
    assert.equal(places.get('osm-node-4826762936')?.admissionInfo?.child, undefined)
    assert.equal(free.price, 0)
    assert.equal(missing.price, null)
    const trip = blank({ ...defaultPrefs(), include: ['admission'], size: 2 }, 'Admission fees')
    trip.days[0].items = [itemAt(paid, 600), itemAt(free, 720), itemAt(missing, 840)]
    const estimate = cost(trip, places)
    assert.equal(estimate.passing.admission, 36000)
    assert.equal(estimate.unknown, 1)
    loadVerifiedData(store)
    assert.equal(store.one("SELECT count(*) AS n FROM sources WHERE id LIKE 'catalog-admission-%'")?.n, 1)
    assert.deepEqual(store.places(false).find(place => place.id === paid.id), paid)
  } finally { store.db.close() }
})

test('museum opening, closing and fee reach planning and are tied to an official dated source', () => {
  const store = new Store(':memory:')
  try {
    loadVerifiedData(store)
    const museum = store.places().find(place => place.names.ko === '소암기념관')!
    assert.equal(museum.price, 0)
    assert.deepEqual(windowsFor(museum, '2026-12-07'), [])
    assert.deepEqual(windowsFor(museum, '2026-12-08'), [['09:00', '18:00']])
    assert.equal(museum.catalogFacts?.[0].observed, '2026-09-30')
    const coast = store.places().find(place => place.id === 'jto-6939')!
    assert.match(coast.source, /CNTS_200000000007625$/)
    assert.equal(coast.price, null)
    assert.equal(coast.hoursWeek, undefined)
    assert.equal(store.places().filter(place => place.names.ko === '넥슨뮤지엄').length, 0)
  } finally { store.db.close() }
})

test('operation research corrects dated values and preserves local changes and scoped evidence', () => {
  const store = new Store(':memory:')
  try {
    loadVerifiedData(store)
    const get = (id: string) => store.places(false).find(place => place.id === id)!
    const museum = get('osm-way-375045060')
    const farm = get('jto-642')
    assert.equal(museum.hoursWeek?.Mo?.[0][1], '18:30')
    assert.deepEqual(farm.hoursWeek?.Tu, [])
    assert.equal(farm.operationEvidence?.sourceDate, '2026-12-04')
    assert.deepEqual([farm.address, farm.lat, farm.lng], ['제주특별자치도 제주시 첨단동길 160-30', 33.4534055, 126.587364])
    const garden = get('jto-3609')
    assert.deepEqual([garden.address, garden.lat, garden.lng], ['제주특별자치도 서귀포시 표선면 번영로 2350-104', 33.41367, 126.75351])
    assert.match(garden.locationSource ?? '', /CNTS_000000000020050/)
    assert.equal(get('osm-node-12803428461').operationEvidence?.visited, '2026-09-19')
    const exhibition = get('osm-way-375049062')
    assert.equal(exhibition.price, null)
    assert.deepEqual(exhibition.operationEvidence?.period, { from: '2026-09-02', through: '2027-01-31' })
    assert.equal(get('osm-node-3201140842').operationEvidence, undefined)
    const art = get('museum-395c5e879b01c7a')
    assert.equal(art.price, 15000)
    assert.equal(art.admissionInfo?.source, 'https://kimtekhwa.com/boardPost/109424/38')
    assert.equal(art.catalogFacts?.find(fact => fact.provider === 'museum')?.adultPrice, 7500)
    const trip = blank({ ...defaultPrefs(), include: ['admission'], size: 2 }, 'Museum admission')
    trip.days[0].items = [itemAt(art, 660)]
    assert.equal(cost(trip, new Map([[art.id, art]])).passing.admission, 30000)

    store.run("DELETE FROM sources WHERE id LIKE 'catalog-operations-%'")
    store.run("DELETE FROM sources WHERE id LIKE 'catalog-admission-%'")
    store.upsertPlace({ ...art, price: 11000, admissionInfo: undefined })
    store.upsertPlace({ ...museum, updated: '2026-12-11', operationEvidence: undefined, hoursWeek: { Mo: [['10:00', '14:00']] } })
    store.upsertPlace({ ...farm, address: '관리자 수정 주소', lat: 33.454, lng: 126.586 })
    loadVerifiedData(store)
    assert.deepEqual([get(farm.id).address, get(farm.id).lat, get(farm.id).lng], ['관리자 수정 주소', 33.454, 126.586])
    assert.equal(get(art.id).price, 11000)
    const snapshot = store.all('SELECT * FROM places ORDER BY id')
    assert.equal(get(museum.id).operationEvidence, undefined)
    assert.deepEqual(get(museum.id).hoursWeek?.Mo, [['10:00', '14:00']])
    loadVerifiedData(store)
    assert.deepEqual(store.all('SELECT * FROM places ORDER BY id'), snapshot)
    assert.equal(store.one("SELECT count(*) AS n FROM sources WHERE id LIKE 'catalog-operations-%'")?.n, 1)
  } finally { store.db.close() }
})

test('the park uses seasonal admission and trail hours when checking a trip', () => {
  const store = new Store(':memory:')
  try {
    loadVerifiedData(store)
    const park = store.places(false).find(place => place.id === 'jto-4138')!
    const places = new Map([[park.id, park]])
    assert.deepEqual(windowsFor(park, '2026-10-31'), [['09:00', '18:00']])
    assert.deepEqual(windowsFor(park, '2026-11-01'), [['09:00', '17:30']])
    assert.deepEqual(windowsFor(park, '2027-02-28'), [['09:00', '17:30']])
    assert.deepEqual(windowsFor(park, '2027-03-01'), [['09:00', '18:00']])

    const winterDay = '2026-12-20'
    const winter = blank({ ...defaultPrefs(), start: winterDay, end: winterDay }, 'Winter visit')
    const hoursConflict = (start: number, duration: number) => {
      winter.days[0].items = [{ ...itemAt(park, start), duration }]
      return constraints(winter, places).some(warning => warning.key === 'hoursConflict')
    }
    assert.equal(hoursConflict(15 * 60, 60), false)
    assert.equal(hoursConflict(15 * 60 + 1, 60), true)
    assert.equal(hoursConflict(15 * 60, 151), true)
  } finally { store.db.close() }
})

test('Snoopy Garden uses the published seasons and admission deadlines in generated and edited trips', () => {
  const store = new Store(':memory:')
  try {
    loadVerifiedData(store)
    const verified = store.places(false).filter(place => place.state === 'verified')
    const garden = verified.find(place => place.id === 'osm-way-1075451809')!
    assert.equal(verified.length, 354)
    assert.equal(verified.filter(place => !place.address).length, 140)
    assert.equal(garden.address, '제주특별자치도 제주시 구좌읍 금백조로 930')
    assert.match(garden.locationSource ?? '', /CNTS_200000000010956/)
    assert.deepEqual(windowsFor(garden, '2027-03-31'), [['09:00', '18:00']])
    assert.deepEqual(windowsFor(garden, '2027-04-01'), [['09:00', '19:00']])
    assert.deepEqual(windowsFor(garden, '2027-09-30'), [['09:00', '19:00']])
    assert.deepEqual(windowsFor(garden, '2027-10-01'), [['09:00', '18:00']])

    const day = '2027-01-05'
    const prefs = { ...defaultPrefs(), start: day, end: day, required: [garden.id] }
    const { trip, warnings } = generate(prefs, [garden])
    assert(trip.days[0].items.some(item => item.place === garden.id))
    assert(!warnings.some(warning => warning.place === garden.id && warning.key === 'hoursUnknown'))
    const check = (date: string, start: number, duration: number) => {
      const edited = blank({ ...prefs, start: date, end: date, deadline: '20:00' }, 'Visit')
      edited.days[0].items = [{ ...itemAt(garden, start), duration }]
      return constraints(edited, new Map([[garden.id, garden]])).some(warning => warning.key === 'hoursConflict')
    }
    assert.equal(check(day, 17 * 60, 60), false)
    assert.equal(check(day, 17 * 60 + 1, 45), true)
    assert.equal(check('2027-07-01', 18 * 60, 60), false)
    assert.equal(check('2027-07-01', 18 * 60 + 1, 45), true)
    assert.equal(check('2027-07-01', 18 * 60, 61), true)
  } finally { store.db.close() }
})

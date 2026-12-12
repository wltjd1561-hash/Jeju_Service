import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { admissionInfoSchema, catalogFactsSchema, catalogRefsSchema, idSchema, operationEvidenceSchema, placeSchema, weeklyHoursSchema, windowSchema, type Place } from '../domain/model'
import type { Store } from './store'

const changes = z.object({
  id: idSchema, name: z.string().min(1),
  hoursWeek: weeklyHoursSchema.optional(), hoursSource: z.url({ protocol: /^https$/ }).optional(),
  address: z.string().min(1).max(240).nullable().optional(),
  locationSource: placeSchema.shape.locationSource,
  price: z.number().int().min(0).max(1000000).nullable().optional(),
  catalogFacts: catalogFactsSchema.optional(), catalogRefs: catalogRefsSchema.optional(),
})
const supplement = z.object({
  checked: z.iso.date(), patches: z.array(changes),
  additions: z.array(placeSchema.refine(place => place.state === 'verified')),
})

function merge(place: Place, patch: z.infer<typeof changes>): Place {
  const hoursWeek = { ...place.hoursWeek }
  if (!place.visitInfo && !place.hours) {
    for (const [day, windows] of Object.entries(patch.hoursWeek ?? {}))
      hoursWeek[day as keyof typeof hoursWeek] ??= windows
  }
  const evidence = new Map(place.catalogFacts?.map(fact => [fact.provider, fact]))
  for (const fact of patch.catalogFacts ?? []) {
    const previous = evidence.get(fact.provider)
    if (!previous || previous.observed <= fact.observed) evidence.set(fact.provider, fact)
  }
  const facts = evidence.size ? [...evidence.values()] : undefined
  const addedHours = Object.keys(hoursWeek).length > Object.keys(place.hoursWeek ?? {}).length
  const addedAddress = !place.address?.trim() && patch.address
  return placeSchema.parse({
    ...place, price: place.price ?? patch.price ?? null,
    ...(addedAddress && { address: addedAddress, locationSource: patch.locationSource ?? place.locationSource }),
    catalogRefs: { ...patch.catalogRefs, ...place.catalogRefs }, catalogFacts: facts,
    hoursWeek: addedHours ? hoursWeek : place.hoursWeek,
    hoursSource: place.hoursSource ?? (addedHours ? patch.hoursSource : undefined),
  })
}

function loadBaseSupplement(store: Store) {
  const raw = readFileSync(new URL('../../data/official/jeju-catalog-supplement.json', import.meta.url))
  const id = 'catalog-supplement-' + createHash('sha256').update(raw).digest('hex').slice(0, 24)
  if (store.one('SELECT 1 FROM sources WHERE id=?', id)) return
  const { checked, patches, additions } = supplement.parse(JSON.parse(raw.toString('utf8')))
  store.tx(() => {
    if (store.one('SELECT 1 FROM sources WHERE id=?', id)) return
    const current = new Map(store.places().map(place => [place.id, place]))
    for (const patch of patches) {
      const place = current.get(patch.id)
      if (place?.state === 'verified' && place.names.ko === patch.name) store.upsertPlace(merge(place, patch))
    }
    for (const place of additions) {
      const existing = current.get(place.id)
      if (!existing) store.upsertPlace(place)
      else if (existing.state === 'verified' && existing.names.ko === place.names.ko)
        store.upsertPlace(merge(existing, { ...place, name: place.names.ko }))
    }
    store.run('INSERT INTO sources VALUES(?,?)', id, JSON.stringify({
      id, url: 'https://www.data.go.kr/data/15041982/fileData.do', agency: '제주관광공사 · 제주특별자치도',
      license: '공공데이터포털 공개 자료 및 출처 표시', notes: 'Official Jeju catalog supplement', updated: checked,
    }))
  })
}

const locationFields = placeSchema.shape
const locationCorrection = z.object({
  previous: z.object({ address: locationFields.address, lat: locationFields.lat, lng: locationFields.lng }),
  address: z.string().min(1).max(240),
  lat: locationFields.lat, lng: locationFields.lng,
  locationSource: z.url({ protocol: /^https$/ }),
})
const research = z.array(z.object({
  id: idSchema, name: z.string().min(1), evidence: operationEvidenceSchema,
  admission: z.number().int().nonnegative().optional(),
  locationCorrection: locationCorrection.optional(),
  weeklyCorrection: z.object({
    previous: windowSchema,
    window: windowSchema,
    closedTuesday: z.boolean().optional(),
  }).optional(),
}))

function loadOperationResearch(store: Store) {
  const raw = readFileSync(new URL('../../data/official/jeju-operation-research.json', import.meta.url))
  const id = 'catalog-operations-' + createHash('sha256').update(raw).digest('hex').slice(0, 24)
  if (store.one('SELECT 1 FROM sources WHERE id=?', id)) return
  const patches = research.parse(JSON.parse(raw.toString('utf8')))
  store.tx(() => {
    if (store.one('SELECT 1 FROM sources WHERE id=?', id)) return
    const current = new Map(store.places(false).map(place => [place.id, place]))
    for (const patch of patches) {
      const place = current.get(patch.id)
      if (place?.state !== 'verified' || place.names.ko !== patch.name) continue
      const evidence = { ...patch.evidence }
      if ([place.updated, place.operationEvidence?.checked, place.visitInfo?.checked,
        ...(place.catalogFacts ?? []).map(fact => fact.observed)].some(date => date && date > evidence.checked)) continue
      let hoursWeek = place.hoursWeek
      let hoursSource = place.hoursSource
      const correction = patch.weeklyCorrection
      if (correction) {
        const entries = Object.entries(place.hoursWeek ?? {})
        const sourceDate = evidence.sourceDate
        if (sourceDate && place.updated < sourceDate &&
          (place.operationEvidence?.sourceDate ?? '') <= sourceDate &&
          (place.catalogFacts ?? []).every(fact => fact.observed < sourceDate) &&
          !place.hours && !place.visitInfo && entries.length === 7 &&
          entries.every(([, windows]) => windows.length === 1 &&
            windows[0][0] === correction.previous[0] && windows[0][1] === correction.previous[1])) {
          hoursWeek = Object.fromEntries(entries.map(([day]) => [day, day === 'Tu' && correction.closedTuesday ? [] : [correction.window]]))
          hoursSource = evidence.source
        } else if (place.operationEvidence?.sourceDate !== sourceDate || hoursSource !== evidence.source ||
          entries.length !== 7 || entries.some(([day, windows]) => day === 'Tu' && correction.closedTuesday
            ? windows.length !== 0
            : windows.length !== 1 || windows[0][0] !== correction.window[0] || windows[0][1] !== correction.window[1])) {
          delete evidence.hours
          if (correction.closedTuesday) delete evidence.closure
        }
      }
      if (patch.admission !== undefined && place.price !== null && place.price !== patch.admission) delete evidence.fee
      const location = patch.locationCorrection
      const correctLocation = location && place.address === location.previous.address &&
        place.lat === location.previous.lat && place.lng === location.previous.lng
      const hasEvidence = evidence.hours || evidence.seasonalHours || evidence.closure || evidence.fee
      if (!hasEvidence && !correctLocation) continue
      store.upsertPlace(placeSchema.parse({
        ...place,
        ...(correctLocation ? { address: location.address, lat: location.lat, lng: location.lng, locationSource: location.locationSource } : {}),
        hoursWeek, hoursSource, price: place.price ?? patch.admission ?? null,
        operationEvidence: hasEvidence ? evidence : place.operationEvidence,
      }))
    }
    store.run('INSERT INTO sources VALUES(?,?)', id, JSON.stringify({
      id, url: 'https://www.visitjeju.net/', agency: '제주 운영 정보 재조사',
      license: '운영 사실 및 개별 근거 링크', notes: 'Place operation research', updated: patches[0]?.evidence.checked,
    }))
  })
}

const admissionResearch = z.object({
  checked: z.iso.date(),
  reference: z.url({ protocol: /^https$/ }),
  places: z.array(admissionInfoSchema.omit({ checked: true }).extend({
    id: idSchema, name: z.string().min(1),
    previousMuseumAdult: admissionInfoSchema.shape.adult.optional(),
    checked: z.iso.date().optional(),
  })),
})

function loadAdmissionResearch(store: Store) {
  const raw = readFileSync(new URL('../../data/official/jeju-admission-fees.json', import.meta.url))
  const id = 'catalog-admission-' + createHash('sha256').update(raw).digest('hex').slice(0, 24)
  if (store.one('SELECT 1 FROM sources WHERE id=?', id)) return
  const { checked, reference, places } = admissionResearch.parse(JSON.parse(raw.toString('utf8')))
  store.tx(() => {
    if (store.one('SELECT 1 FROM sources WHERE id=?', id)) return
    const current = new Map(store.places(false).map(place => [place.id, place]))
    for (const { id: placeId, name, previousMuseumAdult, checked: reviewed = checked, ...info } of places) {
      const place = current.get(placeId)
      if (place?.state !== 'verified' || place.names.ko !== name || place.admissionInfo || place.updated > reviewed) continue
      const eligible = previousMuseumAdult === undefined ? place.price === null
        : place.price === previousMuseumAdult && !place.operationEvidence?.fee &&
          place.catalogFacts?.some(fact => fact.provider === 'museum' &&
            fact.adultPrice === previousMuseumAdult && fact.observed <= reviewed)
      if (eligible) store.upsertPlace({ ...place, price: info.adult, admissionInfo: { ...info, checked: reviewed } })
    }
    store.run('INSERT INTO sources VALUES(?,?)', id, JSON.stringify({
      id, url: reference, agency: '제주특별자치도관광협회 및 시설별 공식 안내',
      updated: [checked, ...places.map(place => place.checked ?? checked)].sort().at(-1),
      license: '개별 확인한 입장료 사실 및 출처 링크', notes: 'Individual admission fee research',
    }))
  })
}

export function loadCatalogSupplement(store: Store) {
  loadBaseSupplement(store)
  loadOperationResearch(store)
  loadAdmissionResearch(store)
}

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { catalogFactsSchema, catalogRefsSchema, idSchema, placeSchema, weeklyHoursSchema, type Place } from '../domain/model'
import type { Store } from './store'

const changes = z.object({
  id: idSchema, name: z.string().min(1),
  hoursWeek: weeklyHoursSchema.optional(), hoursSource: z.url({ protocol: /^https$/ }).optional(),
  address: z.string().min(1).max(240).nullable().optional(),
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
  return placeSchema.parse({
    ...place, address: place.address ?? patch.address ?? null, price: place.price ?? patch.price ?? null,
    catalogRefs: { ...patch.catalogRefs, ...place.catalogRefs }, catalogFacts: facts,
    hoursWeek: addedHours ? hoursWeek : place.hoursWeek,
    hoursSource: place.hoursSource ?? (addedHours ? patch.hoursSource : undefined),
  })
}

export function loadCatalogSupplement(store: Store) {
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

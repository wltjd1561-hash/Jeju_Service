import { seedArrivalSnapshot } from './arrivals'
import { fixturePlaces } from '../../data/fixtures/places'
import { readFileSync } from 'node:fs'
import { placeSchema, statSchema, type Place } from '../domain/model'
import { annualAdmissionsSeries, annualAdmissionsSource, annualAdmissionsUpdated, historicalAdmissionsSeries, officialAdmissions } from '../domain/evidence'
import { loadCatalogSupplement } from './catalog-supplement'
import type { Store } from './store'

const batchId = 'catalog-2026-12-v2'
const localPhotos: Record<string, Place['photo']> = {
  성산일출봉: 'east', 협재해수욕장: 'west', 정방폭포: 'south',
}
const visitBatch = 'catalog-visit-2026-12-04'
const seongsanSource = 'https://www.visitjeju.net/kr/detail/view?contentsid=CONT_000000000500349'
function refreshVisitInfo(store: Store, places: Place[]) {
  if (store.one('SELECT 1 FROM sources WHERE id=?', visitBatch)) return
  store.tx(() => {
    if (store.one('SELECT 1 FROM sources WHERE id=?', visitBatch)) return
    const current = new Map(store.places(false).filter(place => place.state === 'verified').map(place => [place.id, place]))
    const summit = [...current.values()].find(place => place.names.ko === '성산일출봉' && place.source.startsWith('https://www.openstreetmap.org/'))
    if (summit && !summit.visitInfo) store.upsertPlace(placeSchema.parse({ ...summit,
      aliases: summit.aliases ?? places.find(place => place.id === summit.id)?.aliases, price: summit.price ?? 5000, parking: summit.parking ?? true, visitInfo: {
        source: seongsanSource, checked: '2026-12-04', firstMonday: true, adultAdmission: summit.price === null || summit.price === 5000,
        hours: [
          { months: [11, 12, 1, 2], open: '06:00', close: '18:00', lastEntry: '17:00' },
          { months: [3, 4, 9, 10], open: '05:00', close: '19:00', lastEntry: '18:00' },
          { months: [5, 6, 7, 8], open: '04:30', close: '20:00', lastEntry: '19:00' },
        ],
      },
    }))
    for (const source of places) {
      if (!source.aliases && !source.activityMonths) continue
      const existing = current.get(source.id)
      if (existing?.names.ko !== source.names.ko || existing.id === summit?.id) continue
      store.upsertPlace({ ...existing, aliases: existing.aliases ?? source.aliases, activityMonths: existing.activityMonths ?? source.activityMonths })
    }
    store.run('INSERT INTO sources VALUES(?,?)', visitBatch, JSON.stringify({ id: visitBatch, url: seongsanSource,
      agency: '제주관광공사', license: '공식 방문 안내 링크 및 사실 정보', notes: '성산일출봉 방문 정보', updated: '2026-12-04' }))
  })
}
function loadAnnualAdmissions(store: Store) {
  if (store.one('SELECT 1 FROM sources WHERE id=?', annualAdmissionsSeries)) return
  const rows: unknown[] = JSON.parse(readFileSync(new URL('../../data/official/jeju-admissions-2025.json', import.meta.url), 'utf8'))
  const stats = rows.map(row => statSchema.parse(row))
  store.tx(() => {
    if (store.one('SELECT 1 FROM sources WHERE id=?', annualAdmissionsSeries)) return
    for (const stat of stats) store.upsertStat(stat)
    store.run('INSERT INTO sources VALUES(?,?)', annualAdmissionsSeries, JSON.stringify({ id: annualAdmissionsSeries,
      agency: '문화체육관광부', url: annualAdmissionsSource, license: 'KOSIS 통계정보 이용지침(출처 표시)',
      notes: '2025 annual verified site admissions', updated: annualAdmissionsUpdated,
    }))
  })
}
export function loadVerifiedData(store: Store) {
  seedArrivalSnapshot(store)
  loadAnnualAdmissions(store)
  if (store.one('SELECT 1 FROM sources WHERE id=?', visitBatch) && store.one('SELECT 1 FROM sources WHERE id=?', batchId)) {
    loadCatalogSupplement(store)
    return
  }
  const read = (name: string): unknown[] => JSON.parse(readFileSync(new URL('../../data/official/' + name, import.meta.url), 'utf8'))
  const places = [...read('jeju-tourism.json'), ...read('osm-jeju.json')].map(row => {
    const place = placeSchema.parse(row)
    const seasonal = fixturePlaces.find(item => item.seasonSource && item.names.ko === place.names.ko)
    return { ...place, photo: localPhotos[place.names.ko], season: seasonal?.season ?? place.season,
      seasonSource: seasonal?.seasonSource ?? place.seasonSource }

  })
  const series = read('jeju-admissions.json').map(row => statSchema.parse(row))
  store.tx(() => {
    if (store.one('SELECT 1 FROM sources WHERE id=?', batchId)) return
    for (const place of places) store.upsertPlace(place)
    for (const stat of series) store.upsertStat(stat)
    store.run('INSERT INTO sources VALUES(?,?)', batchId, JSON.stringify({ id: batchId,
      agency: '제주관광공사 · 제주특별자치도 · OpenStreetMap',
      url: 'https://www.data.go.kr/data/15041982/fileData.do',
      license: '공공데이터포털 이용허락범위 제한 없음 / ODbL 1.0',
      notes: String(places.length) + ' places · ' + String(series.length) + ' admissions records',
      updated: '2026-12-04',
    }))
  })
  refreshVisitInfo(store, places)
  loadCatalogSupplement(store)
}
export function verifiedSignals(store: Store, places: Place[]) {
  const values = store.all("SELECT document FROM stats WHERE json_extract(document,'$.series') IN (?,?)",
    historicalAdmissionsSeries, annualAdmissionsSeries)
    .map(row => statSchema.parse(JSON.parse(String(row.document))))
  return officialAdmissions(values, places)
}

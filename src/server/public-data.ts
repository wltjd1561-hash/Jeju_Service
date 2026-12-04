import { fixturePlaces } from '../../data/fixtures/places'
import { readFileSync } from 'node:fs'
import { placeSchema, statSchema, type Place } from '../domain/model'
import { officialAdmissions } from '../domain/evidence'
import type { Store } from './store'

const batchId = 'catalog-2026-12-v2'
const localPhotos: Record<string, Place['photo']> = {
  성산일출봉: 'east', 협재해수욕장: 'west', 정방폭포: 'south',
}
export function loadVerifiedData(store: Store) {
  if (store.one('SELECT 1 FROM sources WHERE id=?', batchId)) return
  const read = (name: string): unknown[] => JSON.parse(readFileSync(new URL('../../data/official/' + name, import.meta.url), 'utf8'))
  const places = [...read('jeju-tourism.json'), ...read('osm-jeju.json')].map(row => {
    const place = placeSchema.parse(row)
    const seasonal = fixturePlaces.find(item => item.seasonSource && item.names.ko === place.names.ko)
    return { ...place, photo: localPhotos[place.names.ko], season: seasonal?.season ?? place.season,
      seasonSource: seasonal?.seasonSource }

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
}
export function verifiedSignals(store: Store, places: Place[]) {
  const values = store.all("SELECT document FROM stats WHERE json_extract(document,'$.series')='jeju-admissions-2010-2019'")
    .map(row => statSchema.parse(JSON.parse(String(row.document))))
  return officialAdmissions(values, places)
}

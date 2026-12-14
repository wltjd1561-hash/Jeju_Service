import type { Place } from './model'

export type VisitJejuRecord = { title: string; address: string | null; introduction: string | null }
export type VisitJejuResult = { data: VisitJejuRecord | null; source: string; at: string | null }

export const isVisitJejuContentId = (id: string) => /^(?:CONT|CNTS)_[0-9]{10,20}$/.test(id)

export function visitJejuContentId(place: Pick<Place, 'state' | 'visitInfo' | 'locationSource' | 'operationEvidence' | 'source'>) {
  if (place.state !== 'verified') return null
  for (const source of [place.visitInfo?.source, place.locationSource, place.operationEvidence?.source, place.source]) {
    if (!source) continue
    const url = new URL(source)
    if (url.protocol !== 'https:' || !['www.visitjeju.net', 'visitjeju.net', 'm.visitjeju.net'].includes(url.hostname)
      || !/^\/(kr|en|jp)\/detail\/view\/?$/.test(url.pathname)) continue
    const id = url.searchParams.get('contentsid')
    if (id && isVisitJejuContentId(id)) return id
  }
  return null
}

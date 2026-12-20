import type { Place, TourismStat } from './model'

export const historicalAdmissionsSeries = 'jeju-admissions-2010-2019'
export const annualAdmissionsSeries = 'jeju-admissions-2025'
export const annualAdmissionsSource = 'https://stat.kosis.kr/nsibsHtmlSvc/fileView/FileStbl/fileStblView.do?conn_path=MT_ZTITLE&in_org_id=113&in_tbl_id=DT_113005_FILE2025&tab_yn=N'
export const annualAdmissionsUpdated = '2026-07-28'

export type OfficialSignal = { year: number; visits: number; source: string; observed: string; value: number }
export type OfficialEvidence = Record<string, OfficialSignal>
export function officialAdmissions(rows: TourismStat[], places: Place[]): OfficialEvidence {
  const ids = new Set(places.filter(place => place.state === 'verified').map(place => place.id))
  const comparable = rows.filter(row => row.metric === 'siteAdmissions' && row.unit === '명'
    && (row.series === historicalAdmissionsSeries && row.start <= '2019-01-01'
      || row.series === annualAdmissionsSeries && row.start === '2025-01-01' && row.source === annualAdmissionsSource)
    && row.audience === 'domestic' && row.placeId && ids.has(row.placeId)
    && row.value && row.start.endsWith('-01-01') && row.end === row.start.slice(0, 4) + '-12-31')
  const year = comparable.reduce((max, row) => Math.max(max, Number(row.start.slice(0, 4))), 0)
  const cohort = comparable.filter(row => row.start === year + '-01-01')
  if (cohort.length < 5) return {}
  const max = Math.max(...cohort.map(row => row.value!))
  return Object.fromEntries(cohort.map(row => [row.placeId!, {
    year, visits: row.value!, source: row.source, observed: row.observed,
    value: Math.log1p(row.value!) / Math.log1p(max),
  }]))
}

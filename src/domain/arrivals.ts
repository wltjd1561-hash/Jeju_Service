export const arrivalCadences = ['daily', 'monthly'] as const
export type ArrivalCadence = typeof arrivalCadences[number]
export const arrivalSources = {
  daily: 'https://data.ijto.or.kr/prog/dataPick/bigdata/sub02/view.do?regSn=18',
  monthly: 'https://data.ijto.or.kr/prog/dataPick/bigdata/sub02/view.do?regSn=17',
} as const

export type ArrivalCount = { period: string; domestic: number; international: number; total: number }
export type ArrivalSeries = {
  rows: ArrivalCount[]
  source: string
  state: 'unavailable' | 'verified' | 'pending' | 'failed'
  method: 'snapshot' | 'csv' | null
  verifiedAt: string | null
  attemptedAt: string | null
}
export type TourismArrivals = Record<ArrivalCadence, ArrivalSeries>

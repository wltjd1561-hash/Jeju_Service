export const tourApiFeeSource = 'https://www.data.go.kr/data/15101578/openapi.do'
export type TourApiFeeState = 'ambiguous' | 'unmatched' | 'noFee' | 'needsReview' | 'candidate' | 'unchanged' | 'conflict'

export type TourApiFeeResult = {
  id: string; name: string; current: number | null; state: TourApiFeeState
  contentId?: string; contentTypeId?: '12' | '14' | '28'; candidate?: number; observed?: string[]
}

export type TourApiFeeCheck = Pick<TourApiFeeResult, 'state' | 'current' | 'candidate'> & { checked: string; source: string }

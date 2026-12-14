import { z } from 'zod'
import { isVisitJejuContentId, type VisitJejuRecord, type VisitJejuResult } from '../domain/visit-jeju'
import { requestJson } from './providers'

const record = z.object({
  contentsid: z.string(), title: z.string().trim().min(1).max(300),
  address: z.string().trim().max(400).nullish(), roadaddress: z.string().trim().max(400).nullish(),
  introduction: z.string().trim().max(2000).nullish(),
})
const response = z.object({ result: z.union([z.string(), z.number()]), items: z.array(record).max(100) })
export const visitJejuLocale = (locale: 'ko' | 'en' | 'ja') => ({ ko: 'kr', en: 'en', ja: 'jp' } as const)[locale]

export function visitJejuLookup(key: string, client = fetch) {
  return async (id: string, locale: 'kr' | 'en' | 'jp'): Promise<VisitJejuResult> => {
    const source = 'https://www.visitjeju.net/' + locale + '/detail/view?contentsid=' + encodeURIComponent(id)
    const missing = { data: null, source, at: null }
    if (!isVisitJejuContentId(id)) return missing
    const url = new URL('https://api.visitjeju.net/vsjApi/contents/searchList')
    url.search = new URLSearchParams({ apiKey: key, locale, page: '1', cid: id }).toString()
    const query = await requestJson(url, {}, client)
    const parsed = response.safeParse(query.payload)
    if (!parsed.success || !['00', '200'].includes(String(parsed.data.result))) return missing
    const matches = parsed.data.items.filter(item => item.contentsid === id)
    if (matches.length !== 1) return missing
    const item = matches[0]
    const data: VisitJejuRecord = { title: item.title, address: item.roadaddress || item.address || null,
      introduction: item.introduction || null }
    return { data, source, at: new Date().toISOString() }
  }
}

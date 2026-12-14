import { z } from 'zod'
import { nameTerms, searchTerm } from '../domain/catalog'
import { type Place } from '../domain/model'
import { haversine } from '../domain/planning'
import { requestJson } from './providers'

const endpoint = 'https://apis.data.go.kr/B551011/KorService2/'
export { tourApiFeeSource } from '../domain/tourapi-fees'
import type { TourApiFeeResult } from '../domain/tourapi-fees'
const allowedType = z.enum(['12', '14', '28'])
const location = z.object({
  contentid: z.string().regex(/^\d{1,20}$/),
  contenttypeid: allowedType,
  title: z.string(),
  mapx: z.coerce.number(),
  mapy: z.coerce.number(),
})
const envelope = z.object({ response: z.object({
  header: z.object({ resultCode: z.union([z.string(), z.number().int()]).transform(code => String(code).trim()) }),
  body: z.object({
    items: z.union([z.literal(''), z.object({
      item: z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]).nullish(),
    })]).nullish(),
    totalCount: z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/).transform(Number)]).optional(),
  }).optional(),
}) })
const successCodes = new Set(['0', '00', '0000', 'NORMAL_CODE'])
const noDataCodes = new Set(['3', '03', '0003', 'NODATA_ERROR'])
const gatewayError = z.object({ OpenAPI_ServiceResponse: z.object({
  cmmMsgHeader: z.object({ returnReasonCode: z.union([z.string(), z.number().int()]) }),
}) })
const publicErrorCode = (code: string | number) => /^\d{1,4}$/.test(String(code)) ? String(code) : 'unknown'
const detail = z.object({
  contentid: z.string().regex(/^\d{1,20}$/).optional(),
  contenttypeid: allowedType.optional(),
  usefee: z.string().optional(), usefeeleports: z.string().optional(),
  infoname: z.string().optional(), infotext: z.string().optional(),
})
const compact = (value: string) => searchTerm(value).replace(/[^\p{L}\p{N}]+/gu, '')
const visibleText = (value: string) => value
  .replace(/\\r\\n|\\n/g, '\n')
  .replace(/<br\s*\/?\s*>/gi, '\n').replace(/&nbsp;|&#160;/gi, ' ').replace(/<\/?[^>]+>/g, ' ')
  .trim()
const feeLabels = new Set(['입장료', '입장요금', '입장체험료', '관람료', '관람요금', '이용요금', '이용료'])
const personalSection = /^(?:개인|일반(?:\s*개인)?)$/
const specialSection = /^(?:단체(?:\s*\(\d+\s*(?:명|인)\s*이상\))?|제주도민)$/
const otherAge = /^(?:청소년(?:\s*[/·,]\s*(?:군인|어린이))?|어린이(?:\s*[/·,]\s*(?:어르신(?:\s*이상)?|노인))?|유아|군인|어르신|노인|경로)\s*(?:[:：]\s*)?(?:\d{1,3}(?:,\d{3})+|\d{1,7})\s*원$/
const footnote = /^※\s*(?:자세한\s*사항은\s*홈페이지\s*(?:참고|참조)(?:\s*및\s*전화\s*문의\s*요망)?|무료\s*[:：]?\s*\d+\s*(?:개월|세)\s*이하(?:\s*유아)?)$/

function amount(text: string): number | undefined {
  if (/^(?:입장료\s*[:：]?\s*)?무료$/.test(text)) return 0
  let personal = true
  const fees = new Set<number>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-•]\s*/, '')
    if (!line || footnote.test(line)) continue
    const section = /^\[([^\]]+)\]$/.exec(line)?.[1].trim()
    if (section !== undefined) {
      personal = personalSection.test(section)
      if (!personal && !specialSection.test(section)) return undefined
      continue
    }
    if (otherAge.test(line)) continue
    const match = /^(?:일반(?:\s*성인)?|성인(?:\s*개인)?)\s*[:：]?\s*(\d{1,7}|\d{1,3}(?:,\d{3})+)\s*원$/.exec(line)
    if (!match) return undefined
    const fee = Number(match[1].replace(/,/g, ''))
    if (fee <= 0 || fee > 1000000) return undefined
    if (personal) fees.add(fee)
  }
  if (fees.size === 1) return [...fees][0]
}

export function tourApiFeeLookup(key: string, client = fetch) {
  async function page(operation: 'locationBasedList2' | 'detailIntro2' | 'detailInfo2', query: Record<string, string>, size: number) {
    const url = new URL(operation, endpoint)
    url.search = new URLSearchParams({ serviceKey: key, MobileOS: 'ETC', MobileApp: 'JEJUON', _type: 'json',
      numOfRows: String(size), pageNo: '1', ...query }).toString()
    const response = await requestJson(url, { cache: 'no-store' }, client)
    if (response.error) throw Error('TourAPI ' + operation + ': ' + response.error)
    const parsed = envelope.safeParse(response.payload)
    if (!parsed.success) {
      const gateway = gatewayError.safeParse(response.payload)
      const problem = gateway.success
        ? 'gateway error code ' + publicErrorCode(gateway.data.OpenAPI_ServiceResponse.cmmMsgHeader.returnReasonCode)
        : 'unexpected response'
      throw Error('TourAPI ' + operation + ': ' + problem)
    }
    const { header, body } = parsed.data.response
    if (noDataCodes.has(header.resultCode)) return []
    if (!successCodes.has(header.resultCode))
      throw Error('TourAPI ' + operation + ': result code ' + publicErrorCode(header.resultCode))
    if (!body || body.totalCount === undefined) throw Error('TourAPI ' + operation + ': missing result count')
    const item = typeof body.items === 'object' ? body.items?.item : undefined
    const rows = Array.isArray(item) ? item : item ? [item] : []
    if (rows.length !== body.totalCount) throw Error('TourAPI ' + operation + ': incomplete result')
    return rows
  }

  return async (place: Place): Promise<TourApiFeeResult> => {
    const identity = { id: place.id, name: place.names.ko, current: place.price }
    const names = new Set(nameTerms(place).map(compact).filter(Boolean))
    const entries = await page('locationBasedList2', {
      mapX: String(place.lng), mapY: String(place.lat), radius: '500', arrange: 'Q',
    }, 100)
    const candidates = new Map<string, z.infer<typeof location>>()
    for (const entry of entries) {
      const hit = location.safeParse(entry)
      if (!hit.success || !names.has(compact(hit.data.title))) continue
      if (haversine(place, { lat: hit.data.mapy, lng: hit.data.mapx }) <= .5) {
        candidates.set(hit.data.contentid + ':' + hit.data.contenttypeid, hit.data)
      }
    }
    if (candidates.size !== 1) return { ...identity, state: candidates.size ? 'ambiguous' : 'unmatched' }
    const hit = [...candidates.values()][0]
    const query = { contentId: hit.contentid, contentTypeId: hit.contenttypeid }
    const intro = await page('detailIntro2', query, 100)
    const info = await page('detailInfo2', query, 100)
    const evidence = new Set<string>()
    for (const row of [...intro, ...info]) {
      const parsed = detail.safeParse(row)
      if (!parsed.success || (parsed.data.contentid && parsed.data.contentid !== hit.contentid) ||
          (parsed.data.contenttypeid && parsed.data.contenttypeid !== hit.contenttypeid))
        throw Error('TourAPI detail: unexpected place or field format')
      const { usefee, usefeeleports, infoname, infotext } = parsed.data
      for (const value of [usefee, usefeeleports, infoname && feeLabels.has(compact(infoname)) ? infotext : undefined]) {
        const text = value && visibleText(value)
        if (text) evidence.add(text)
      }
    }
    const observed = [...evidence].map(text => text.slice(0, 1000))
    const parsed = [...evidence].map(text => text.length <= 1000 ? amount(text) : undefined)
    const unique = new Set(parsed)
    const candidate = unique.size === 1 ? parsed[0] : undefined
    const state = !observed.length ? 'noFee' : candidate === undefined ? 'needsReview' :
      place.price === null ? 'candidate' : place.price === candidate ? 'unchanged' : 'conflict'
    return { ...identity, ...query, state, ...(candidate !== undefined && { candidate }), observed }
  }
}

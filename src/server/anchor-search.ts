import { z } from 'zod'
import { searchTerm } from '../domain/catalog'
import { type AnchorReference, type AnchorResult } from '../domain/model'
import { requestJson } from './providers'

export const anchorSearchInput = z.object({
  query: z.string().trim().min(2).max(180),
  scope: z.enum(['lodging', 'arrival']),
  method: z.enum(['address', 'keyword']).optional(),
})
type Input = z.infer<typeof anchorSearchInput>
const demoLodging = { name: '서귀포 돌담 스테이 (시연)', address: '서귀포시 예시마을길 17', lat: 33.25471, lng: 126.56126, source: 'demo' as const }
const demoReturn = { name: '제주 렌터카 반납 지점 (시연)', address: '제주시 예시공항길 12', lat: 33.502, lng: 126.482, source: 'demo' as const }
const document = z.object({
  address_name: z.string(), x: z.string(), y: z.string(), id: z.string().optional(),
  place_name: z.string().optional(), road_address_name: z.string().optional(),
  category_group_code: z.string().optional(),
  road_address: z.object({ address_name: z.string(), building_name: z.string().optional() }).nullish(),
})

export function anchorProvider(key: string | undefined, demo: boolean, client = fetch) {
  const source = key ? 'kakao' : demo ? 'demo' : 'off'
  async function search(input: Input): Promise<AnchorResult[] | null> {
    if (source === 'off') return null
    if (source === 'demo') {
      const term = searchTerm(input.query)
      const base = input.scope === 'lodging' ? demoLodging : demoReturn
      const addresses = input.scope === 'lodging' ? [base.address, '서귀포시 시연동 17-2'] : [base.address]
      if (input.method !== 'keyword' && addresses.some(value => searchTerm(value) === term)) {
        return [{ ...base, method: 'address' }]
      }
      return input.method !== 'address' && searchTerm(base.name).includes(term)
        ? [{ ...base, method: 'keyword', placeId: input.scope === 'lodging' ? '901' : '902' }] : []
    }
    const method = input.method ?? (/\d/.test(input.query) ? 'address' : 'keyword')
    const lookup = async (kind: typeof method) => {
      const count = kind === 'address' ? 10 : 15
      const url = new URL('https://dapi.kakao.com/v2/local/search/' + kind + '.json')
      const query = /제주|서귀포|jeju|seogwipo/i.test(input.query) ? input.query : '제주 ' + input.query
      url.search = new URLSearchParams({ query, size: String(count) }).toString()
      if (kind === 'address') url.searchParams.set('analyze_type', 'exact')
      if (kind === 'keyword' && input.scope === 'lodging') url.searchParams.set('category_group_code', 'AD5')
      const result = await requestJson(url, { headers: { Authorization: 'KakaoAK ' + key }, cache: 'no-store' }, client)
      const decoded = z.object({ documents: z.array(document) }).safeParse(result.payload)
      if (!decoded.success) return null
      return decoded.data.documents.flatMap(hit => {
        const lat = Number(hit.y), lng = Number(hit.x)
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 33.1 || lat > 33.62 || lng < 126.1 || lng > 127.05
          || !/제주특별자치도|^제주[ 시]|^서귀포/.test(hit.address_name)) return []
        if (kind === 'keyword' && (!hit.id || !/^\d{1,24}$/.test(hit.id) || !hit.place_name)) return []
        const address = hit.road_address_name || hit.road_address?.address_name || hit.address_name
        return [{ name: hit.place_name || hit.road_address?.building_name || address, address, lat, lng, method: kind,
          ...(kind === 'keyword' && { placeId: hit.id }), source: 'kakao' as const }]
      })
    }
    const results = await lookup(method)
    return results?.length === 0 && !input.method && method === 'address' ? lookup('keyword') : results
  }
  async function resolve(reference: AnchorReference, scope: Input['scope']) {
    const results = await search({ query: reference.query, method: reference.method, scope })
    return reference.method === 'address' ? results?.length === 1 ? results[0] : undefined
      : results?.find(result => result.placeId === reference.placeId)
  }
  return { source, search, resolve }
}

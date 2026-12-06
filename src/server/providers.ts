import { z } from 'zod'
import type { Place, TransitDetails } from '../domain/model'
import { odsayRequest, parseOdsay } from './odsay-response'
import { leg } from '../domain/planning'

export type Observation<T> = { state: 'live' | 'cached' | 'estimated' | 'unknown'; data: T | null; source: string; at: string | null; reason?: string }
export type Provider<T, I> = (input: I) => Promise<Observation<T>>
type Direction = { km: number | null; minutes: number | null; points?: [number, number][]; transit?: TransitDetails }
export type RouteRequest = { from: Place; to: Place; mode: 'car' | 'transit' | 'walk' }
export const routeSource = 'https://developers.kakaomobility.com/guide/navi-api/start'
export const weatherSource = 'https://www.data.go.kr/data/15084084/openapi.do'
export const catalogSource = 'https://www.visitjeju.net/kr/visitJejuApi'
export const statsSource = 'https://data.ijto.or.kr/bigdata/sub01.do'
export const unavailable = <T>(source: string, reason = 'unconfigured'): Observation<T> => ({ source, reason, state: 'unknown', data: null, at: null })

export async function requestJson(url: URL, init: RequestInit = {}, client = fetch) {
  try {
    const response = await client(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(4500) })
    if (!response.ok) return { error: response.status === 429 ? 'rateLimit' : response.status === 401 || response.status === 403 ? 'providerAccess' : 'providerError' }
    return { payload: await response.json() as unknown }
  } catch (error) {
    return { error: error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'providerError' }
  }
}
const direction = z.object({ routes: z.array(z.object({
  summary: z.object({ distance: z.number().nonnegative(), duration: z.number().nonnegative() }),
  sections: z.array(z.object({ roads: z.array(z.object({ vertexes: z.array(z.number()) })) })),
})) })
export function kakaoDirections(key: string, client = fetch): Provider<Direction, RouteRequest> {
  return async ({ from, to, mode }) => {
    if (mode !== 'car' || from.island || to.island) return unavailable(routeSource, 'unsupported')
    const url = new URL('https://apis-navi.kakaomobility.com/v1/directions')
    url.search = new URLSearchParams({ origin: from.lng + ',' + from.lat, destination: to.lng + ',' + to.lat }).toString()
    const query = await requestJson(url, { headers: { Authorization: 'KakaoAK ' + key } }, client)
    if (query.error) return unavailable(routeSource, query.error)
    const parsed = direction.safeParse(query.payload)
    if (!parsed.success || !parsed.data.routes.length) return unavailable(routeSource, 'providerError')
    const route = parsed.data.routes[0]
    const points: [number, number][] = []
    for (const section of route.sections) for (const road of section.roads) {
      for (let i = 1; i < road.vertexes.length; i += 2) points.push([road.vertexes[i - 1], road.vertexes[i]])
    }
    return { state: 'live', source: routeSource, at: new Date().toISOString(),
      data: { km: route.summary.distance / 1000, minutes: Math.round(route.summary.duration / 60), points } }
  }
}
export const transitSource = 'https://lab.odsay.com/guide/releaseReference'
export function odsayDirections(key: string, client = fetch): Provider<Direction, RouteRequest> {
  return async ({ from, to, mode }) => {
    if (mode !== 'transit' || from.island || to.island) return unavailable(transitSource, 'unsupported')
    const request = odsayRequest([from.lng, from.lat], [to.lng, to.lat], key)
    const query = await requestJson(request, {}, client)
    if (query.error) return unavailable(transitSource, query.error)
    const data = parseOdsay(query.payload)
    return data ? { state: 'live', source: transitSource, at: new Date().toISOString(), data }
      : unavailable(transitSource, 'noUsableRoute')
  }
}
export const demoDirections: Provider<Direction, RouteRequest> = async ({ from, to, mode }) => ({
  state: 'estimated', data: leg(from, to, mode), at: null, source: 'haversine',
})
export const connections = [
  { id: 'catalog', source: catalogSource, state: 'unknown' },
  { id: 'statistics', source: statsSource, state: 'unknown' },
  { id: 'routes', source: routeSource, state: 'estimated' },
  { id: 'weather', source: weatherSource, state: 'unknown' },
  { id: 'congestion', source: statsSource, state: 'unknown' },
  { id: 'llm', source: '', state: 'unknown' },
]

export type WeatherReading = { temperature: number | null; precipitation: string | null; wind: number | null; observed: string; kind: 'observation' }
type WeatherGrid = { nx: number; ny: number }
const forecastResponse = z.object({ response: z.object({
  header: z.object({ resultCode: z.string() }),
  body: z.object({ items: z.object({ item: z.array(z.object({
    category: z.string(), obsrValue: z.coerce.string(), baseDate: z.string().regex(/^\d{8}$/), baseTime: z.string().regex(/^\d{4}$/),
  })) }) }).optional(),
}) })
export function kmaObservations(key: string, client = fetch, clock = () => new Date()): Provider<WeatherReading, WeatherGrid> {
  return async ({ nx, ny }) => {
    const now = clock()
    // Use the most recent full hour with at least 45 minutes for release lag.
    const kst = new Date(now.getTime() + (9 * 60 - 45) * 60000)
    const base = kst.toISOString()
    const url = new URL('https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst')
    url.search = new URLSearchParams({
      serviceKey: key, pageNo: '1', numOfRows: '40', dataType: 'JSON',
      base_date: base.slice(0, 10).replaceAll('-', ''), base_time: base.slice(11, 13) + '00', nx: String(nx), ny: String(ny),
    }).toString()
    const query = await requestJson(url, {}, client)
    if (query.error) return unavailable(weatherSource, query.error)
    const parsed = forecastResponse.safeParse(query.payload)
    if (!parsed.success || !['00', '0'].includes(parsed.data.response.header.resultCode)) return unavailable(weatherSource, 'providerError')
    const items = parsed.data.response.body?.items.item ?? []
    if (!items.length) return unavailable(weatherSource, 'providerError')
    const timestamp = items[0]
    const date = timestamp.baseDate
    const time = timestamp.baseTime
    const observed = new Date(date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6) + 'T' + time.slice(0, 2) + ':' + time.slice(2) + ':00+09:00')
    const age = now.getTime() - observed.getTime()
    if (Number.isNaN(age) || age > 120 * 60000 || age < 0) return unavailable(weatherSource, 'stale')
    const values = new Map(items.map(item => [item.category, item.obsrValue]))
    const value = (key: string) => {
      const raw = values.get(key)
      return raw && Number.isFinite(Number(raw)) && Number(raw) > -900 ? Number(raw) : null
    }
    const rain = values.get('PTY')
    const data: WeatherReading = { kind: 'observation', observed: observed.toISOString(),
      temperature: value('T1H'), wind: value('WSD'), precipitation: rain && /^[0-9]$/.test(rain) ? rain : null }
    return { state: 'live', source: weatherSource, at: now.toISOString(), data }
  }
}

// Observation requests may share a short cache when the provider contract permits it.
export function cachedProvider<T, I>(provider: Provider<T, I>, freshnessMs: number): Provider<T, I> {
  const cache = new Map<string, { candidates: Observation<T>; until: number }>()
  const inflight = new Map<string, Promise<Observation<T>>>()
  return async input => {
    const key = JSON.stringify(input)
    const found = cache.get(key)
    if (found && found.until > Date.now()) return { ...found.candidates, state: 'cached' }
    const pending = inflight.get(key)
    if (pending) return pending
    const request = provider(input).then(result => {
      if (result.state === 'live' && freshnessMs > 0) {
        if (cache.size >= 150) cache.clear()
        cache.set(key, { candidates: result, until: Date.now() + freshnessMs })
      }
      return result
    }).finally(() => inflight.delete(key))
    inflight.set(key, request)
    return request
  }
}

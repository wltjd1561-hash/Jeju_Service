import { z } from 'zod'
import type { Place, WeatherEvidence } from '../domain/model'
import { requestJson, weatherSource } from './providers'

const skyLabels = { '1': 'clear', '2': 'partlyCloudy', '3': 'mostlyCloudy', '4': 'overcast' } as const

const forecastResponse = z.object({ response: z.object({
  header: z.object({ resultCode: z.string() }),
  body: z.object({ items: z.object({ item: z.array(z.object({
    category: z.string(), fcstValue: z.coerce.string(), fcstDate: z.string(), fcstTime: z.string(),
  })) }) }).optional(),
}) })

// KMA DFS Lambert conformal grid, 5 km spacing, WGS84 coordinates.
export function jejuGrid({ lat, lng }: Pick<Place, 'lat' | 'lng'>) {
  const rad = Math.PI / 180
  const tangent = (degrees: number) => Math.tan(Math.PI / 4 + degrees * rad / 2)
  const sn = Math.log(Math.cos(30 * rad) / Math.cos(60 * rad)) / Math.log(tangent(60) / tangent(30))
  const sf = Math.pow(tangent(30), sn) * Math.cos(30 * rad) / sn
  const scale = 6371.00877 / 5
  const ro = scale * sf / Math.pow(tangent(38), sn)
  const ra = scale * sf / Math.pow(tangent(lat), sn)
  const theta = (lng - 126) * rad * sn
  return { nx: Math.round(ra * Math.sin(theta) + 43), ny: Math.round(ro - ra * Math.cos(theta) + 136) }
}
function latestCycle(clock: Date) {
  // Use the previous release until ten minutes after each nominal issue time.
  const kst = new Date(clock.getTime() + (9 * 60 - 10) * 60000)
  let hour = kst.getUTCHours()
  if (hour < 2) {
    kst.setUTCDate(kst.getUTCDate() - 1)
    hour = 23
  }
  return { base_date: kst.toISOString().slice(0, 10).replaceAll('-', ''),
    base_time: String(2 + 3 * Math.floor((hour - 2) / 3)).padStart(2, '0') + '00' }
}
const forecastHour = (day: string, time: string) => new Date(day + 'T' + time.slice(0, 2) + ':00:00+09:00')
export function withinForecastWindow(day: string, time: string, now: Date) {
  const delta = forecastHour(day, time).getTime() - now.getTime()
  return Number.isFinite(delta) && delta > -3600000 && delta <= 72 * 3600000
}

type GridForecast = { checkedAt: string; hours: Map<string, Map<string, string>> }

export function kmaForecast(key: string, client = fetch, clock = () => new Date()) {
  const cache = new Map<string, { data: GridForecast | null; expires: number }>()
  const inflight = new Map<string, Promise<GridForecast | null>>()
  let quotaDay = ''
  let dayCalls = 0
  let minuteCalls: number[] = []

  async function lookup(now: Date, grid: ReturnType<typeof jejuGrid>, cycle: ReturnType<typeof latestCycle>) {
    const cacheKey = [cycle.base_date, cycle.base_time, grid.nx, grid.ny].join('/')
    const current = now.getTime()
    const cached = cache.get(cacheKey)
    if (cached && current < cached.expires) return cached.data
    const pending = inflight.get(cacheKey)
    if (pending) return pending
    const today = new Date(current + 9 * 3600000).toISOString().slice(0, 10)
    if (quotaDay !== today) {
      quotaDay = today
      dayCalls = 0
    }
    minuteCalls = minuteCalls.filter(at => current - at < 60000)
    if (minuteCalls.length >= 24 || dayCalls >= 1500 || inflight.size >= 12) return null
    minuteCalls.push(current)
    dayCalls++
    const url = new URL('https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst')
    url.search = new URLSearchParams({ serviceKey: key, pageNo: '1', numOfRows: '1200', dataType: 'JSON',
      ...cycle, nx: String(grid.nx), ny: String(grid.ny) }).toString()
    const request = requestJson(url, {}, client).then(query => {
      const read = forecastResponse.safeParse(query.payload)
      const rows = read.success && ['00', '0'].includes(read.data.response.header.resultCode)
        ? read.data.response.body?.items.item ?? [] : []
      const hours = new Map<string, Map<string, string>>()
      for (const row of rows) {
        if (!['PTY', 'WSD', 'TMP', 'SKY'].includes(row.category)) continue
        const key = row.fcstDate + row.fcstTime
        if (!hours.has(key)) hours.set(key, new Map())
        hours.get(key)!.set(row.category, row.fcstValue)
      }
      const data = hours.size ? { hours, checkedAt: now.toISOString() } : null
      if (cache.size >= 150) cache.delete(cache.keys().next().value!)
      cache.set(cacheKey, { data, expires: current + (data ? 15 * 60000 : 60000) })
      return data
    }).finally(() => inflight.delete(cacheKey))
    inflight.set(cacheKey, request)
    return request
  }

  return async (place: Pick<Place, 'lat' | 'lng'>, day: string, time: string): Promise<WeatherEvidence | null> => {
    const now = clock()
    if (!withinForecastWindow(day, time, now)) return null
    const cycle = latestCycle(now)
    const date = cycle.base_date
    const issuedAt = forecastHour(date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6), cycle.base_time).toISOString()
    const grid = await lookup(now, jejuGrid(place), cycle)
    const values = grid?.hours.get(day.replaceAll('-', '') + time.slice(0, 2) + '00')
    if (!grid || !values) return null
    const pty = values.get('PTY')
    const wind = values.get('WSD')
    const tmp = values.get('TMP')
    const skyCode = values.get('SKY')
    const degrees = tmp && /^-?\d+(?:\.\d+)?$/.test(tmp) ? Number(tmp) : undefined
    const temperature = degrees !== undefined && Math.abs(degrees) <= 80 ? degrees : undefined
    const sky = skyCode && Object.hasOwn(skyLabels, skyCode) ? skyLabels[skyCode as keyof typeof skyLabels] : undefined
    const precipitation = (['0', '1', '2', '3', '4'] as const).find(code => code === pty) ?? null
    const speed = wind && /^\d+(?:\.\d+)?$/.test(wind) ? Number(wind) : null
    if (precipitation === null && speed === null) return null
    return { from: weatherSource, issuedAt, validAt: forecastHour(day, time).toISOString(),
      checkedAt: grid.checkedAt, precipitation, wind: speed, ...(temperature !== undefined && { temperature }), ...(sky && { sky }) }
  }
}
export type ForecastLookup = ReturnType<typeof kmaForecast>
export const weatherRisk = (value: WeatherEvidence) =>
  ['1', '2', '3', '4'].includes(value.precipitation ?? '') || (value.wind ?? 0) >= 10

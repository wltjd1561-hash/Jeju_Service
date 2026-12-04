import { z } from 'zod'
import type { Place, WeatherEvidence } from '../domain/model'
import { requestJson, weatherSource } from './providers'

const forecast = z.object({ response: z.object({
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
export function kmaForecast(key: string, client = fetch, clock = () => new Date()) {
  return async (place: Pick<Place, 'lat' | 'lng'>, day: string, time: string): Promise<WeatherEvidence | null> => {
    const now = clock()
    const validAt = new Date(day + 'T' + time.slice(0, 2) + ':00:00+09:00')
    const delta = validAt.getTime() - now.getTime()
    if (!Number.isFinite(delta) || delta < -3600000 || delta > 72 * 3600000) return null
    const { nx, ny } = jejuGrid(place)
    const url = new URL('https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst')
    url.search = new URLSearchParams({ serviceKey: key, pageNo: '1', numOfRows: '1200', dataType: 'JSON',
      ...latestCycle(now), nx: String(nx), ny: String(ny) }).toString()
    const query = await requestJson(url, {}, client)
    const read = forecast.safeParse(query.payload)
    if (!read.success || !['00', '0'].includes(read.data.response.header.resultCode)) return null
    const values = new Map((read.data.response.body?.items.item ?? []).filter(row =>
      row.fcstDate === day.replaceAll('-', '') && row.fcstTime === time.slice(0, 2) + '00').map(row => [row.category, row.fcstValue]))
    const pty = values.get('PTY')
    const wind = values.get('WSD')
    const precipitation = pty && /^[0-9]$/.test(pty) ? pty : null
    const speed = wind && /^\d+(?:\.\d+)?$/.test(wind) ? Number(wind) : null
    if (precipitation === null && speed === null) return null
    return { from: weatherSource, validAt: validAt.toISOString(), checkedAt: now.toISOString(), precipitation, wind: speed }
  }
}
export const weatherRisk = (value: WeatherEvidence) =>
  ['1', '2', '3', '4'].includes(value.precipitation ?? '') || (value.wind ?? 0) >= 10

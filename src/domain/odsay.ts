import { z } from 'zod'

export const odsayOrigin = 'https://api.odsay.com'

const minutes = z.number().int().nonnegative()
const text = z.string().trim().min(1)
const bus = z.object({
  trafficType: z.literal(2), startName: text, endName: text,
  lane: z.array(z.object({ busNo: text })).min(1),
})
const walking = z.object({ trafficType: z.literal(3), sectionTime: minutes })
const path = z.object({
  pathType: z.literal(2), info: z.object({ totalTime: minutes.positive() }),
  subPath: z.array(z.discriminatedUnion('trafficType', [bus, walking])).min(1),
})
const envelope = z.object({ error: z.array(z.unknown()).optional(), result: z.object({ path: z.array(z.unknown()) }) })

export type BusRoute = {
  total: number; walking: number; transfers: number
  buses: { numbers: string[]; board: string; alight: string }[]
}

export function readBusRoute(payload: unknown): BusRoute | null {
  const response = envelope.safeParse(payload)
  if (!response.success || response.data.error?.length) return null
  for (const candidate of response.data.result.path) {
    const route = path.safeParse(candidate)
    if (!route.success) continue
    const buses = route.data.subPath.flatMap(part => part.trafficType === 2
      ? [{ numbers: [...new Set(part.lane.map(lane => lane.busNo))], board: part.startName, alight: part.endName }] : [])
    const walking = route.data.subPath.reduce((sum, part) => part.trafficType === 3 ? sum + part.sectionTime : sum, 0)
    if (buses.length && walking <= route.data.info.totalTime) return {
      total: route.data.info.totalTime, walking, transfers: buses.length - 1, buses,
    }
  }
  return null
}

export async function lookupBusRoute(key: string, from: { lng: number; lat: number }, to: { lng: number; lat: number }, signal: AbortSignal) {
  const url = new URL('/v1/api/searchPubTransPathT', odsayOrigin)
  url.search = new URLSearchParams({
    SX: String(from.lng), SY: String(from.lat), EX: String(to.lng), EY: String(to.lat),
    SearchType: '0', SearchPathType: '2', output: 'json', apiKey: key,
  }).toString()
  const response = await fetch(url, {
    credentials: 'omit', referrerPolicy: 'origin', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  })
  return response.ok ? readBusRoute(await response.json()) : null
}

import { z } from 'zod'
import type { TransitDetails } from '../domain/model'

const minutes = z.number().int().min(0).max(1440)
const meters = z.number().nonnegative()
const text = z.string().trim().min(1).max(120)
const stepSchema = z.discriminatedUnion('trafficType', [
  z.object({ trafficType: z.literal(3), sectionTime: minutes, distance: meters }),
  z.object({ trafficType: z.literal(2), sectionTime: minutes, startName: text, endName: text,
    lane: z.array(z.object({ busNo: z.union([text, z.number().int().nonnegative()]) })).min(1).max(30) }),
])
const pathSchema = z.object({ pathType: z.literal(2),
  info: z.object({ totalTime: minutes.positive(), totalWalk: meters, totalDistance: meters.optional() }),
  subPath: z.array(stepSchema).min(1).max(40),
})
const envelope = z.object({ error: z.unknown().optional(),
  result: z.object({ searchType: z.number().optional(), path: z.array(z.unknown()).max(100) }),
})

export function parseOdsay(payload: unknown): { minutes: number; km: number | null; transit: TransitDetails } | null {
  const parsed = envelope.safeParse(payload)
  if (!parsed.success || parsed.data.error || (parsed.data.result.searchType ?? 0) !== 0) return null
  for (const candidate of parsed.data.result.path) {
    const path = pathSchema.safeParse(candidate)
    if (!path.success || !path.data.subPath.some(step => step.trafficType === 2)) continue
    const { info, subPath } = path.data
    const steps: TransitDetails['steps'] = subPath.map(step => step.trafficType === 3
      ? { type: 'walk', minutes: step.sectionTime, meters: step.distance }
      : { type: 'bus', minutes: step.sectionTime, board: step.startName, alight: step.endName,
        buses: [...new Set(step.lane.map(lane => String(lane.busNo)))] })
    return {
      minutes: info.totalTime, km: info.totalDistance === undefined ? null : info.totalDistance / 1000,
      transit: {
        steps, walkingMeters: info.totalWalk,
        walkingMinutes: subPath.reduce((sum, step) => sum + (step.trafficType === 3 ? step.sectionTime : 0), 0),
        transfers: subPath.filter(step => step.trafficType === 2).length - 1,
      },
    }
  }
  return null
}

export function odsayRequest(start: [number, number], end: [number, number], key: string) {
  const url = new URL('https://api.odsay.com/v1/api/searchPubTransPathT')
  url.search = new URLSearchParams({ SX: String(start[0]), SY: String(start[1]), EX: String(end[0]), EY: String(end[1]),
    SearchType: '0', SearchPathType: '2', output: 'json', lang: '0', ...(key ? { apiKey: key } : {}) }).toString()
  return url
}

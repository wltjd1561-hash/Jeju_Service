import { asMinutes, type AnchorResult, type AnchorScope, type Place, type Preferences } from './model'

export const privateStayId = 'private-stay'
export const privateArrivalId = 'private-arrival'
export const privateDepartureId = 'private-departure'
export const privatePickupId = 'private-pickup'
export const privateAnchorIds = { lodging: privateStayId, arrival: privateArrivalId, departure: privateDepartureId, pickup: privatePickupId }
export const privateAnchor = (id: string) => Object.values(privateAnchorIds).some(value => id === value)
export function privateReferences(prefs: Preferences, includeUnusedDeparture = false) {
  return { lodging: prefs.lodging, arrival: prefs.returnPoint, departure: prefs.pickupPoint && !includeUnusedDeparture ? undefined : prefs.departurePoint, pickup: prefs.pickupPoint }
}
export const privateScopes = Object.keys(privateAnchorIds) as AnchorScope[]
const publicData = 'https://www.data.go.kr/data/15013112/standard.do'

function point(id: string, names: Place['names'], address: string, lat: number, lng: number,
  region: Place['region'], source: string, state: Place['state'] = 'verified'): Place {
  return { id, names, address, lat, lng, region, source, state, tags: ['culture'], category: 'landmark',
    setting: 'unknown', minutes: 15, price: null, hours: null, island: false, hidden: false,
    parking: null, charging: null, accessible: null, season: null, updated: '2026-12-06' }
}

export const transportAnchors = [
  point('anchor-jeju-airport', { ko: '제주국제공항', en: 'Jeju International Airport', ja: '済州国際空港' },
    '제주시 공항로 2', 33.5070772, 126.4934311, 'north', publicData),
  point('anchor-jeju-coastal', { ko: '제주항 연안여객터미널', en: 'Jeju Port Coastal Ferry Terminal', ja: '済州港沿岸旅客ターミナル' },
    '제주시 임항로 111', 33.5195432, 126.5350548, 'north', publicData),
  point('anchor-jeju-international', { ko: '제주항 국제여객터미널', en: 'Jeju Port International Ferry Terminal', ja: '済州港国際旅客ターミナル' },
    '제주시 임항로 191', 33.5219764, 126.5434403, 'north', publicData),
  { ...point('anchor-jeju-bus', { ko: '제주시외버스터미널', en: 'Jeju Intercity Bus Terminal', ja: '済州市外バスターミナル' },
    '제주시 서광로 174', 33.4997233, 126.514873, 'north', publicData), aliases: ['제주버스터미널'] },
  { ...point('anchor-seogwipo-bus', { ko: '서귀포버스터미널', en: 'Seogwipo Bus Terminal', ja: '西帰浦バスターミナル' },
    '서귀포시 일주동로 9217', 33.248423, 126.50807, 'south', 'https://www.openstreetmap.org/node/368736808'),
    aliases: ['서귀포시외버스터미널'], rights: 'ODbL 1.0' },
]
const transportById = new Map(transportAnchors.map(place => [place.id, place]))
export const transportAnchor = (id: string) => transportById.has(id)
export const isTravelAnchor = (id: string) => privateAnchor(id) || transportAnchor(id)
export const anchorPlace = (map: Map<string, Place>, id: string | null) => id ? map.get(id) ?? transportById.get(id) : undefined

export function resolvedAnchor(id: string, result: AnchorResult) {
  const { name, address, lat, lng, source } = result
  const region = lat < 33.34 ? 'south' : lng > 126.73 ? 'east' : lng < 126.37 ? 'west' : 'north'
  return point(id, { ko: name, en: '', ja: '' }, address, lat, lng, region,
    'https://developers.kakao.com/docs/ko/local/dev-guide', source === 'demo' ? 'demo' : 'verified')
}

export function dayAnchors(date: string, prefs: Preferences) {
  if (!prefs.dailyAnchors) return { from: prefs.from ?? prefs.stay, to: prefs.to ?? prefs.stay }
  const stay = prefs.lodging ? privateStayId : prefs.stay
  const destination = prefs.returnPoint ? privateArrivalId : prefs.to
  const firstDeparture = prefs.pickupPoint && prefs.mode === 'car' ? privatePickupId
    : prefs.departurePoint ? privateDepartureId : prefs.from ?? (prefs.checkInAt ? null : stay)
  return {
    from: date === prefs.start ? firstDeparture : stay,
    to: date === prefs.end ? destination ?? stay : stay,
  }
}

export function dayDeadline(date: string, prefs: Preferences) {
  if (prefs.dailyAnchors && date === prefs.end && prefs.arrivalBy) return asMinutes(prefs.arrivalBy)
  const deadline = asMinutes(prefs.deadline)
  return prefs.dailyAnchors && date === prefs.start && prefs.checkInAt
    ? Math.min(1439, Math.max(deadline, asMinutes(prefs.checkInAt) + checkInMinutes)) : deadline
}

export const pickupMinutes = 30
export const checkInMinutes = 20
export const firstDepartureMinutes = 9 * 60

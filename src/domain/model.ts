import { z } from 'zod'
import { regions } from './catalog'
export { regions } from './catalog'

export const locales = ['ko', 'en', 'ja'] as const
export type Locale = typeof locales[number]
export const themes = ['nature', 'beach', 'culture', 'food', 'cafe', 'indoor', 'activity'] as const
export const modes = ['car', 'transit', 'walk'] as const
export const parties = ['couple', 'family', 'friends', 'solo'] as const
export const costTypes = ['admission', 'food', 'transport', 'other'] as const
export const version = '2.1.0'
export const demoUpdated = '2026-12-04'
export const localDate = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(now)
export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
export const dateSpan = (start: string, end: string) => 1 + Math.round((Date.parse(end) - Date.parse(start)) / 86400000)
export const minutes = (value: number) => [Math.floor(value / 60), value % 60].map(part => String(part).padStart(2, '0')).join(':')
export const asMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
export const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
const nullableId = idSchema.nullable()
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const translated = z.object({ ko: z.string().min(1).max(300), en: z.string().max(300), ja: z.string().max(300) })
const weekdays = z.enum(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'])
export const windowSchema = z.tuple([time, time]).refine(([open, close]) => open < close)
export const weeklyHoursSchema = z.partialRecord(weekdays, z.array(windowSchema).max(6))
const catalogProvider = z.enum(['visitjeju', 'tourapi', 'museum'])
export const catalogFacilityKeys = ['accessibleParking', 'accessibleElevator', 'accessibleToilet', 'toiletTurningSpace', 'accessibleSeating', 'childcare', 'infoDesk'] as const
const notice = z.string().min(1).max(300)
const admissionAmount = z.number().int().min(0).max(1000000)
export const admissionInfoSchema = z.object({
  adult: admissionAmount, youth: admissionAmount.optional(), child: admissionAmount.optional(), note: notice.optional(),
  source: z.url({ protocol: /^https$/ }), checked: z.iso.date(),
})
export const catalogFactsSchema = z.array(z.object({
  provider: catalogProvider, source: z.url({ protocol: /^https$/ }), observed: z.iso.date(),
  hoursDays: z.array(weekdays).max(7).optional(), rest: windowSchema.optional(), holidayHours: windowSchema.optional(),
  facilities: z.partialRecord(z.enum(catalogFacilityKeys), z.boolean()).optional(), facilityNote: notice.optional(),
  openingNotice: notice.optional(), closureNotice: notice.optional(), admissionNotice: notice.optional(),
  adultPrice: z.number().int().min(0).max(1000000).optional(),
})).max(3)
export const catalogRefsSchema = z.partialRecord(catalogProvider, z.string().min(1).max(100))
const seasonalHoursSchema = z.array(z.object({
  months: z.array(z.number().int().min(1).max(12)).min(1), open: time, close: time, lastEntry: time,
}).refine(h => h.open < h.lastEntry && h.lastEntry <= h.close)).min(1)
export const operationEvidenceSchema = z.object({
  hours: notice.optional(), closure: notice.optional(), fee: notice.optional(),
  source: z.url({ protocol: /^https$/ }), comparison: z.url({ protocol: /^https$/ }).optional(),
  checked: z.iso.date(), sourceDate: z.iso.date().optional(), since: z.iso.date().optional(),
  visited: z.union([z.iso.date(), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)]).optional(),
  scopedHours: z.boolean().optional(), seasonalHours: seasonalHoursSchema.optional(),
  period: z.object({ from: z.iso.date(), through: z.iso.date() }).refine(value => value.from <= value.through).optional(),
})
export const placeSchema = z.object({
  id: idSchema, names: translated, region: z.enum(regions), tags: z.array(z.enum(themes)).min(1).max(7),
  category: z.enum(['landmark', 'beach', 'museum', 'market', 'cafe', 'restaurant', 'experience', 'shopping']),
  lat: z.number().min(33).max(34), lng: z.number().min(125).max(128),
  setting: z.enum(['indoor', 'outdoor', 'mixed', 'unknown']), minutes: z.number().int().min(15).max(240),
  price: z.number().int().min(0).max(1000000).nullable(), hours: z.tuple([time, time]).nullable(),
  island: z.boolean(), hidden: z.boolean(), parking: z.boolean().nullable().default(null),
  charging: z.boolean().nullable().default(null), accessible: z.boolean().nullable().default(null),
  source: z.url({ protocol: /^https$/ }), state: z.enum(['demo', 'verified']), updated: z.iso.date(),
  rights: z.string().max(200).optional(),
  infoDeskAccessible: z.boolean().optional(),
  hoursWeek: weeklyHoursSchema.optional(),
  hoursSource: z.url({ protocol: /^https$/ }).optional(),
  catalogFacts: catalogFactsSchema.optional(), catalogRefs: catalogRefsSchema.optional(),
  sourceId: z.string().max(100).optional(), address: z.string().max(240).nullable().default(null),
  locationSource: z.url({ protocol: /^https$/ }).optional(),
  description: translated.optional(), season: z.enum(['spring', 'summer', 'autumn', 'winter']).nullable().default(null),
  seasonSource: z.url({ protocol: /^https$/ }).optional(),
  aliases: z.array(z.string().min(1).max(120)).max(16).optional(),
  activityMonths: z.array(z.number().int().min(1).max(12)).min(1).max(12).optional(),
  operationEvidence: operationEvidenceSchema.optional(),
  admissionInfo: admissionInfoSchema.optional(),
  visitInfo: z.object({
    source: z.url({ protocol: /^https$/ }), checked: z.iso.date(), firstMonday: z.boolean(),
    adultAdmission: z.boolean(),
    hours: seasonalHoursSchema,
  }).optional(),
  photo: z.enum(['east', 'west', 'north', 'south', 'forest']).optional(),
}).refine(place => !place.hours || place.hours[0] < place.hours[1], { message: 'hours' })
export type Place = z.infer<typeof placeSchema>
const date = z.iso.date().refine(value => value >= '2000-01-01' && value <= '2100-12-31')
export const anchorReferenceSchema = z.object({
  query: z.string().trim().min(2).max(180),
  // Retain old search text so that a previously saved trip still opens.
  method: z.enum(['address', 'keyword']),
})
export const anchorScopes = ['lodging', 'arrival', 'departure', 'pickup'] as const
export type AnchorScope = typeof anchorScopes[number]
export type AnchorReference = z.infer<typeof anchorReferenceSchema>
export type AnchorResult = {
  name: string; address: string; lat: number; lng: number; method: AnchorReference['method'];
  placeId?: string; source: 'kakao' | 'demo'
}
export const preferencesSchema = z.object({
  catalog: z.enum(['demo', 'verified']).optional(),
  start: date, end: date, party: z.enum(parties), size: z.number().int().min(1).max(12),
  age: z.enum(['', '20s', '30s', '40s', '50s+']), interests: z.array(z.enum(themes)).max(5),
  region: z.enum(['', ...regions]), pace: z.enum(['relaxed', 'balanced', 'active']),
  mode: z.enum(modes), driving: z.enum(['beginner', 'regular', 'experienced']),
  from: nullableId, to: nullableId, stay: nullableId, deadline: time,
  dailyAnchors: z.literal(true).optional(), lodging: anchorReferenceSchema.optional(), returnPoint: anchorReferenceSchema.optional(),
  departurePoint: anchorReferenceSchema.optional(), pickupPoint: anchorReferenceSchema.optional(),
  checkInAt: time.optional(), arrivalBy: time.optional(),
  budget: z.number().int().min(0).max(100000000).nullable(), budgetScope: z.enum(['group', 'person']),
  include: z.array(z.enum(costTypes)).max(4), extra: z.number().int().min(0).max(100000000),
  required: z.array(idSchema).max(20), exclude: z.array(idSchema).max(40), visited: z.array(idSchema).max(40),
  breaks: z.boolean(), consent: z.boolean(),
}).refine(p => (!p.checkInAt || (Boolean(p.lodging) && p.checkInAt <= '23:39')) && (!p.pickupPoint || p.mode === 'car'), { message: 'invalid' })
  .refine(p => dateSpan(p.start, p.end) >= 1 && dateSpan(p.start, p.end) <= 14, { message: 'dates' })
export type Preferences = z.infer<typeof preferencesSchema>
export const planPlaceConflicts = (prefs: Preferences) => prefs.required.filter(id => prefs.exclude.includes(id))
export function defaultPrefs(): Preferences {
  const start = localDate()
  return { start, end: addDays(start, 2), party: 'couple', size: 2, age: '', interests: ['nature'], region: '',
    pace: 'balanced', mode: 'car', driving: 'beginner', from: null, to: null, stay: null, deadline: '18:00',
    budget: null, budgetScope: 'group', include: ['admission', 'food', 'transport'], extra: 0,
    required: [], exclude: [], visited: [], breaks: true, consent: false }
}
export const itemSchema = z.object({
  id: idSchema, place: nullableId, kind: z.enum(['place', 'meal', 'rest']),
  time, duration: z.number().int().min(5).max(480), locked: z.boolean(),
  visit: z.enum(['pending', 'done', 'skipped']), actual: z.number().int().min(1).max(1440).nullable(),
  evidence: z.object({ score: z.number().min(0).max(1), version: z.string().max(30),
    official: z.object({ year: z.number().int(), visits: z.number().int().positive(), source: z.url({ protocol: /^https$/ }), observed: z.iso.date() }).optional(),
    reviews: z.number().int().min(5).optional(),
  }).optional(),
  note: z.string().max(500), reasons: z.array(z.string().max(80)).max(10),
}).refine(item => (item.kind === 'place') === Boolean(item.place))
export type Item = z.infer<typeof itemSchema>
export const daySchema = z.object({ date, items: z.array(itemSchema).max(30) })
export type Day = z.infer<typeof daySchema>
export const weatherEvidenceSchema = z.object({
  from: z.literal('https://www.data.go.kr/data/15084084/openapi.do'),
  issuedAt: z.iso.datetime().optional(), validAt: z.iso.datetime(), checkedAt: z.iso.datetime(),
  precipitation: z.enum(['0', '1', '2', '3', '4']).nullable(), wind: z.number().nonnegative().nullable(),
  temperature: z.number().optional(), sky: z.enum(['clear', 'partlyCloudy', 'mostlyCloudy', 'overcast']).optional(),
})
export type WeatherEvidence = z.infer<typeof weatherEvidenceSchema>
const weatherDecisionSchema = z.object({
  date, place: idSchema, time, evidence: weatherEvidenceSchema, laterEvidence: weatherEvidenceSchema.optional(),
  risk: z.enum(['clear', 'rain', 'wind', 'rainWind']),
  action: z.enum(['kept', 'protected', 'substituted', 'rescheduled']),
  result: z.object({ id: idSchema, place: idSchema, time, duration: z.number().int().min(5).max(480) }),
  swapped: z.object({ id: idSchema, place: idSchema, time, duration: z.number().int().min(5).max(480) }).optional(),
})
export type WeatherDecision = z.infer<typeof weatherDecisionSchema>
export const tripSchema = z.object({
  id: idSchema, title: z.string().trim().min(1).max(100), origin: z.enum(['ai', 'manual', 'copied']),
  sourcePost: nullableId, run: nullableId, prefs: preferencesSchema,
  days: z.array(daySchema).min(1).max(14), weatherChecks: z.array(weatherDecisionSchema).max(56).optional(), status: z.enum(['planned', 'ongoing', 'finished']),
  revision: z.number().int().min(0), updated: z.string().max(40),
}).refine(trip => trip.days.length === dateSpan(trip.prefs.start, trip.prefs.end)
  && trip.days.every((day, index) => day.date === addDays(trip.prefs.start, index))
  && new Set(trip.days.flatMap(day => day.items.map(item => item.id))).size === trip.days.flatMap(day => day.items).length)
export type Trip = z.infer<typeof tripSchema>
export type PublicItem = Pick<Item, 'place' | 'kind' | 'time' | 'duration'>
export type Snapshot = {
  catalog?: 'demo' | 'verified'
  title: string
  days: PublicItem[][]
  mode: Preferences['mode']
  party: Preferences['party']
  cost: number
  size: number
  regions: Place['region'][]
}
export type SessionUser = { id: string; nickname: string; locale: Locale; role: 'member' | 'admin'; fixture: boolean }
export type Post = {
  id: string; authorId: string; nickname: string; title: string; description: string; tags: Place['tags'];
  travelled: boolean; fixture: boolean; created: string; snapshot: Snapshot;
  rating: number | null; reviewCount: number; likes: number; saves: number; imports: number; liked: boolean; saved: boolean;
}
export const ratingSchema = z.object({
  satisfaction: z.number().int().min(1).max(5), convenience: z.number().int().min(1).max(5).nullable(),
  driving: z.number().int().min(1).max(5).nullable(), pace: z.number().int().min(1).max(5).nullable(),
  value: z.number().int().min(1).max(5).nullable(), minutes: z.number().int().min(1).max(20000).nullable(),
  party: z.enum(parties).nullable(), text: z.string().trim().min(1).max(2000), travelled: z.boolean(),
})
export type Rating = z.infer<typeof ratingSchema>
export type Review = Rating & { authorId: string; nickname: string; fixture: boolean; created: string }
export type Comment = { id: string; authorId: string; nickname: string; body: string; fixture: boolean; created: string }
export type PostDetail = Post & { reviews: Review[]; comments: Comment[]; reportStatus: 'open' | 'resolved' | null }
export const triggers = ['rain', 'crowd', 'delay', 'closure', 'fatigue'] as const
export const replanSchema = z.object({
  trigger: z.enum(triggers), day: z.number().int().min(0).max(13), place: nullableId,
  weatherMode: z.enum(['simulation', 'official']).optional(),
  delay: z.number().int().min(5).max(180), now: time.nullable(), preferences: preferencesSchema.optional(),
})
export type ReplanInput = z.infer<typeof replanSchema>
export type Warning = { key: string; place?: string; date?: string }
export type Replan = { id: string; trip: Trip; warnings: Warning[]; base: number; trigger: string; weather?: WeatherEvidence }
export const statSchema = z.object({
  id: idSchema, source: z.url({ protocol: /^https$/ }), agency: z.string().min(1).max(100),
  metric: z.string().min(1).max(100), unit: z.string().min(1).max(50), definition: z.string().min(1).max(300),
  start: date, end: date, region: z.enum(regions), value: z.number().nonnegative().nullable(),
  license: z.string().min(1).max(200), observed: date,
  placeId: idSchema.optional(), audience: z.enum(['domestic', 'international']).optional(), series: idSchema.optional(),
}).refine(stat => stat.end >= stat.start && stat.observed >= stat.end)
export type TourismStat = z.infer<typeof statSchema>

export type RoadLeg = {
  from: string; to: string; km: number | null; minutes: number | null
  state: 'live' | 'cached' | 'estimated' | 'unknown'; source: string; at: string | null
  points?: [number, number][]
}
export type RuntimeInfo = {
  production: boolean; mapKey: string | null
  odsay?: { key: string; origin: string } | null
  directions: boolean; forecasts: boolean
  anchorSearch?: 'kakao' | 'demo' | 'off'
  visitJeju?: boolean
  tourApiFees?: boolean
}

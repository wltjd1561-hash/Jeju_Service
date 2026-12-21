import { anchorPlace, checkInMinutes, dayAnchors, dayDeadline, firstDepartureMinutes, isTravelAnchor, pickupMinutes, privateAnchor, privatePickupId, privateStayId } from './anchors'
import type { OfficialEvidence } from './evidence'
import { byPlace } from './catalog'
export { byPlace } from './catalog'
import { addDays, asMinutes, dateSpan, localDate, minutes, version, type Day, type Item, type Place, type Preferences, type ReplanInput, type RoadLeg, type Snapshot, type Trip, type Warning } from './model'

export type Quality = Record<string, { value: number; n: number }>
export const weights = { interests: 35, distance: 25, fit: 13, community: 10, diversity: 5, season: 5, official: 7 } as const
export const algorithm = 'rules-' + version

export function haversine(a: Pick<Place, 'lat' | 'lng'>, b: Pick<Place, 'lat' | 'lng'>) {
  const r = Math.PI / 180
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(h))
}
export function leg(from: Place | undefined, to: Place | undefined, mode: Preferences['mode']) {
  if (!from || !to) return { km: null, minutes: null }
  if (from.id === to.id) return { km: 0, minutes: 0 }
  const km = haversine(from, to)
  if (from.island || to.island) return { km, minutes: null }
  const speed = { car: 37, transit: 22, walk: 4 }[mode]
  return { km, minutes: Math.max(5, Math.ceil(km / speed * 60 + (mode === 'transit' ? 15 : 0))) }
}
export const findPlace = (places: Map<string, Place>, id: string | null) => id ? places.get(id) : undefined

export function route(day: Day, places: Map<string, Place>, prefs: Preferences, roads: RoadLeg[] = []) {
  const segments = new Map(roads.filter(road => road.state === 'live' || road.state === 'cached')
    .map(road => [road.from + ':' + road.to, road]))
  const between = (from: string, to: string, item: string) => {
    const road = segments.get(from + ':' + to)
    if (from !== to && prefs.mode === 'car' && road && road.km !== null && road.minutes !== null) return { ...road, item }
    const estimate = from === to ? { km: 0, minutes: 0 } : leg(anchorPlace(places, from), anchorPlace(places, to), prefs.mode)
    return { from, to, item, ...estimate, state: estimate.minutes === null ? 'unknown' as const : 'estimated' as const, at: null, source: '' }
  }
  const anchors = dayAnchors(day.date, prefs)
  let from = anchors.from
  const legs = day.items.flatMap(item => {
    if (item.visit === 'skipped' || !item.place) return []
    const segment = from ? [between(from, item.place, item.id)] : []
    from = item.place
    return segment
  })
  if (from && anchors.to && (prefs.dailyAnchors || day.items.some(item => item.place && item.visit !== 'skipped')))
    legs.push(between(from, anchors.to, ''))
  return legs
}

export function summarizeLegs(legs: RoadLeg[]) {
  const segments = legs.filter(leg => leg.from !== leg.to)
  const sum = (key: 'km' | 'minutes') => {
    const values = segments.flatMap(segment => segment[key] ?? [])
    return values.length ? values.reduce((total, value) => total + value, 0) : null
  }
  const verified = segments.some(segment => segment.state === 'live' || segment.state === 'cached')
  const estimated = segments.some(segment => segment.state === 'estimated' || (segment.state === 'unknown' && segment.km !== null))
  const kind = !segments.length ? 'noTravelSegments' : verified && estimated ? 'travelMixed'
    : verified ? segments.some(segment => segment.state === 'cached') ? 'roadChecked' : 'roadLive'
      : estimated ? 'estimated' : 'unknown'
  return { kind, km: sum('km'), minutes: sum('minutes'), partial: segments.some(segment => segment.km === null || segment.minutes === null) }
}

export function totals(trip: Trip, places: Map<string, Place>, roads: RoadLeg[] = []) {
  const legs = trip.days.flatMap(day => route(day, places, trip.prefs, roads))
  return legs.reduce((acc, segment) => ({
    km: acc.km + (segment.km ?? 0), minutes: acc.minutes + (segment.minutes ?? 0),
    unknown: acc.unknown + Number(segment.minutes === null),
  }), { km: 0, minutes: 0, unknown: 0 })
}
export function cost(trip: Trip, places: Map<string, Place>, roads: RoadLeg[] = []) {
  const p = trip.prefs
  const items = trip.days.flatMap(day => day.items)
  const locations = items.filter(item => item.kind === 'place' && item.visit !== 'skipped' && (!item.place || !isTravelAnchor(item.place)))
  const passing = { admission: 0, food: 0, transport: 0, other: 0 }
  let unknown = 0
  if (p.include.includes('admission')) {
    for (const item of locations) {
      const place = findPlace(places, item.place)
      if (place?.category === 'restaurant' || place?.category === 'cafe' || place?.category === 'market') {
        if (p.include.includes('food')) {
          if (place.price === null) unknown++
          else passing.food += place.price * p.size
        }
      } else if (place?.price == null) unknown++
      else passing.admission += place.price * p.size
    }
  } else if (p.include.includes('food')) {
    for (const item of locations) {
      const place = findPlace(places, item.place)
      if (!place || !['restaurant', 'cafe', 'market'].includes(place.category)) continue
      if (place.price === null) unknown++
      else passing.food += place.price * p.size
    }
  }
  if (p.include.includes('food')) passing.food += items.filter(item => item.kind === 'meal' && item.visit !== 'skipped').length * 15000 * p.size
  if (p.include.includes('transport')) {
    const distance = totals(trip, places, roads)
    unknown += distance.unknown
    passing.transport = p.mode === 'car' ? Math.ceil(distance.km * 180 / 100) * 100 : p.mode === 'transit'
      ? trip.days.filter(day => day.items.length).length * 3200 * p.size : 0
  }
  if (p.include.includes('other')) passing.other = p.extra
  const total = Object.values(passing).reduce((sum, n) => sum + n, 0)
  const limit = p.budget === null ? null : p.budget * (p.budgetScope === 'person' ? p.size : 1)
  return { passing, total, unknown, perPerson: Math.round(total / p.size), over: limit !== null && total > limit }
}

export function itemAt(place: Place | null, time: number, kind: Item['kind'] = 'place', reasons: string[] = []): Item {
  return { id: crypto.randomUUID(), place: place?.id ?? null, kind, time: minutes(Math.max(0, Math.min(time, 1439))),
    duration: place?.minutes ?? (kind === 'meal' ? 50 : 25), locked: false, visit: 'pending', actual: null, note: '', reasons }
}
export function blank(prefs: Preferences, title: string, origin: Trip['origin'] = 'manual'): Trip {
  return { id: crypto.randomUUID(), title, origin, prefs, sourcePost: null, run: null, status: 'planned', revision: 0,
    days: Array.from({ length: dateSpan(prefs.start, prefs.end) }, (_, i) => ({ date: addDays(prefs.start, i), items: [] })),
    updated: new Date().toISOString() }
}
export function eligible(place: Place, p: Preferences) {
  return !isTravelAnchor(place.id) && !place.hidden && !place.island && !p.exclude.includes(place.id)
}
export function windowsFor(place: Place, day: string) {
  const weekday = (['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const)[new Date(day + 'T00:00:00Z').getUTCDay()]
  if (place.visitInfo?.firstMonday && weekday === 'Mo' && Number(day.slice(8, 10)) <= 7) return []
  const published = hoursForMonth(place, day)
  if (published) return [[published.open, published.close]] as [string, string][]
  return place.hoursWeek?.[weekday] ?? (place.hours ? [place.hours] : undefined)
}
const monthOf = (day: string) => Number(day.slice(5, 7))
function hoursForMonth(place: Place, day: string) {
  const evidence = place.operationEvidence
  const seasonal = place.visitInfo?.hours ?? (!evidence?.period && !evidence?.visited ? evidence?.seasonalHours : undefined)
  return seasonal?.find(hours => hours.months.includes(monthOf(day)))
}
const inActivitySeason = (place: Place, day: string) => !place.activityMonths || place.activityMonths.includes(monthOf(day))
function openStart(place: Place, day: string, arrival: number, duration: number, deadline: number) {
  if (!inActivitySeason(place, day)) return null
  const windows = windowsFor(place, day) ?? [['00:00', '23:59']]
  const lastEntry = hoursForMonth(place, day)?.lastEntry
  for (const [open, close] of windows) {
    const start = Math.max(arrival, asMinutes(open))
    if ((!lastEntry || start <= asMinutes(lastEntry)) && start + duration <= Math.min(deadline, asMinutes(close))) return start
  }
  return null
}

export function diningOptions(trip: Trip, dayIndex: number, places: Map<string, Place>, category: 'restaurant' | 'cafe', mealId?: string) {
  const day = trip.days[dayIndex]
  const meal = mealId && day.items.find(item => item.id === mealId && item.kind === 'meal' && item.visit === 'pending' && !item.locked)
  if (category === 'restaurant' ? !meal : day.items.length >= 30) return []

  const prefs = trip.prefs
  const active = day.items.filter(item => item.visit !== 'skipped').sort((a, b) => a.time.localeCompare(b.time))
  const anchors = dayAnchors(day.date, prefs)
  const used = new Set(active.map(item => item.place))
  const lastTime = dayDeadline(day.date, prefs)
  const lunchCutoff = meal && asMinutes(meal.time) >= 690 && asMinutes(meal.time) + meal.duration <= 840 ? 840 : lastTime
  const gaps = (meal ? [active.indexOf(meal)] : Array.from({ length: active.length + 1 }, (_, i) => i)).flatMap(index => {
    const before = active.slice(0, index)
    const after = active.slice(index + Number(Boolean(meal)))
    const fromId = before.findLast(item => item.place)?.place ?? anchors.from
    const toId = after.find(item => item.place)?.place ?? anchors.to
    const from = anchorPlace(places, fromId)
    const to = anchorPlace(places, toId)
    if ((fromId && !from) || (toId && !to)) return []
    const start = Math.max(firstDepartureMinutes, ...before.map(item => asMinutes(item.time) + item.duration))
    return [{ from, to, start, end: Math.min(lastTime, after[0] ? asMinutes(after[0].time) : lastTime) }]
  })
  const options = [...places.values()].flatMap(place => {
    if (place.category !== category || place.state !== (prefs.catalog ?? 'demo') || !eligible(place, prefs)
      || used.has(place.id) || !windowsFor(place, day.date)?.length) return []
    const duration = meal ? meal.duration : place.minutes
    const visits = gaps.flatMap(({ from, to, start, end }) => {
      const inbound = from ? leg(from, place, prefs.mode).minutes : 0
      const outbound = to ? leg(place, to, prefs.mode).minutes : 0
      const direct = from && to ? leg(from, to, prefs.mode).minutes : 0
      if (inbound === null || outbound === null || direct === null) return []
      const earliest = Math.max(start + inbound, meal ? asMinutes(meal.time) : start)
      const time = openStart(place, day.date, earliest, duration, Math.min(end - outbound, lunchCutoff))
      if (time === null) return []
      return [{ place, time, duration, extraTravel: Math.max(0, inbound + outbound - direct) }]
    })
    return visits.sort((a, b) => a.extraTravel - b.extraTravel || a.time - b.time).slice(0, 1)
  })
  return options.sort((a, b) => a.extraTravel - b.extraTravel || a.time - b.time || a.place.names.ko.localeCompare(b.place.names.ko)).slice(0, 3)
}
function seasonFor(date: string) {
  const month = Number(date.slice(5, 7))
  return month >= 3 && month <= 5 ? 'spring' : month >= 6 && month <= 8 ? 'summer'
    : month >= 9 && month <= 11 ? 'autumn' : 'winter'
}
export function score(place: Place, p: Preferences, previous: Place | undefined, quality: Quality, official: OfficialEvidence = {}, day = p.start) {
  const match = p.interests.filter(tag => place.tags.includes(tag))
  const segment = leg(previous, place, p.mode).minutes
  const maxTravel = p.mode === 'car' && p.driving === 'beginner' ? 45 : 85
  const published = place.state === 'verified' ? official[place.id] : undefined
  const inSeason = place.seasonSource && place.season ? place.season === seasonFor(day) : undefined
  const signals = {
    interests: p.interests.length ? match.length / p.interests.length : undefined,
    distance: segment === null ? undefined : Math.max(0, 1 - segment / maxTravel),
    fit: (Number(!p.region || p.region === place.region) * 2 + Number(p.party !== 'family' || place.minutes <= 90)
      + (p.budget === null ? 1 : place.price === null ? .25 : Number(place.price <= p.budget / (p.budgetScope === 'group' ? p.size : 1)))) / 4,
    community: quality[place.id]?.value,
    diversity: Number(!p.visited.includes(place.id)),
    season: inSeason === undefined ? undefined : Number(inSeason),
    official: published?.value,
  }
  let numerator = 0
  let denominator = 0
  for (const key of Object.keys(weights) as (keyof typeof weights)[]) {
    const signal = signals[key]
    if (signal === undefined) continue
    numerator += signal * weights[key]
    denominator += weights[key]
  }
  return { score: numerator / denominator, reasons: [...match, ...(p.region === place.region ? ['regionMatch'] : []),
    ...(segment !== null && segment < 25 ? ['nearby'] : []), ...(quality[place.id] ? ['reviewSignal'] : []),
    ...(published ? ['officialSignal'] : []), ...(inSeason ? ['seasonMatch'] : []),
    ...(!p.visited.includes(place.id) ? ['newPlace'] : [])],
    weights, signals, official: published, reviews: quality[place.id]?.n,
  }
}
export function generate(prefs: Preferences, places: Place[], quality: Quality = {}, title = '제주 여행', official: OfficialEvidence = {}) {
  const trip = blank(prefs, title, 'ai')
  trip.run = crypto.randomUUID()
  const map = byPlace(places)
  const pool = places.filter(place => eligible(place, prefs))
  const required = new Set(prefs.required)
  const used = new Set<string>()
  const arrivalBlocked = new Set<string>()
  const target = { relaxed: 2, balanced: 3, active: 4 }[prefs.pace]
  const warnings: Warning[] = []
  let budgetLimited = false
  const lunch = (after: number, limit: number) => {
    const start = Math.max(after, 11 * 60 + 30)
    const item = itemAt(null, start, 'meal')
    return start + item.duration <= Math.min(limit, 14 * 60) ? item : null
  }
  const canAfford = (day: Day, items: Item[]) => {
    if (prefs.budget === null) return true
    const proposed = { ...trip, days: trip.days.map(entry => entry === day ? { ...day, items: [...day.items, ...items] } : entry) }
    const affordable = !cost(proposed, map).over
    if (!affordable) budgetLimited = true
    return affordable
  }
  for (const day of trip.days) {
    const anchors = dayAnchors(day.date, prefs)
    const firstDay = day.date === prefs.start
    const cutoff = dayDeadline(day.date, prefs)
    const checkIn = firstDay && prefs.checkInAt ? map.get(privateStayId) : undefined
    const checkInTime = checkIn && prefs.checkInAt ? asMinutes(prefs.checkInAt) : null
    const finalDestination = anchorPlace(map, anchors.to)
    let end = firstDepartureMinutes
    let current = anchorPlace(map, anchors.from)
    const pickup = firstDay && prefs.mode === 'car' ? map.get(privatePickupId) : undefined
    if (pickup) {
      day.items.push({ ...itemAt(pickup, end), duration: pickupMinutes, locked: true })
      end += pickupMinutes
      current = pickup
    }
    let anchor = current
    let hadLunch = false
    let count = 0
    function fill(deadline: number, destination: Place | undefined, targetCount: number) {
      for (; count < targetCount; count++) {
        const candidates = pool.filter(place => !used.has(place.id)).flatMap(place => {
          const segment = leg(current, place, prefs.mode)
          const travel = segment.minutes ?? 0
          const limit = prefs.mode === 'walk' ? 75 : prefs.mode === 'car' && prefs.driving === 'beginner' ? 60 : 105
          if (travel > limit) return []
          const onward = leg(place, destination, prefs.mode).minutes ?? 0
          const finishBy = deadline - onward
          const earliest = openStart(place, day.date, end + travel, place.minutes, finishBy)
          if (earliest === null) {
            if (prefs.dailyAnchors && day.date === prefs.end && prefs.arrivalBy && required.has(place.id)
              && deadline === cutoff && destination?.id === finalDestination?.id) {
              const withoutArrivalLimit = Math.max(deadline, asMinutes(prefs.deadline) - onward)
              if (finishBy < withoutArrivalLimit && openStart(place, day.date, end + travel, place.minutes, withoutArrivalLimit) !== null)
                arrivalBlocked.add(place.id)
            }
            return []
          }
          let start = earliest
          let meal: Item | null = null
          if (prefs.breaks && !hadLunch && !lunch(earliest + place.minutes, finishBy)) {
            const before = lunch(end, deadline)
            const later = before && openStart(place, day.date, asMinutes(before.time) + before.duration + travel, place.minutes, finishBy)
            if (before && later !== null) {
              meal = before
              start = later
            }
          }
          const rank = score(place, prefs, current, quality, official, day.date)
          let item = itemAt(place, start, 'place', rank.reasons)
          item.evidence = { score: rank.score, version: algorithm, official: rank.official, reviews: rank.reviews }
          if (meal && !canAfford(day, [meal, item])) {
            meal = null
            start = earliest
            item = { ...item, time: minutes(start) }
          }
          if (!required.has(place.id) && !canAfford(day, meal ? [meal, item] : [item])) return []
          const local = place.region === (anchor?.region ?? prefs.region)
          return [{ place, start, item, meal, required: required.has(place.id), rank: rank.score + (local ? 0.25 : 0) }]
        }).sort((a, b) => Number(b.required) - Number(a.required) || b.rank - a.rank || a.place.id.localeCompare(b.place.id))
        const chosen = candidates[0]
        if (!chosen) break
        if (chosen.meal) {
          day.items.push(chosen.meal)
          hadLunch = true
        }
        const item = chosen.item
        item.locked = required.has(chosen.place.id)
        day.items.push(item)
        end = chosen.start + chosen.place.minutes
        current = chosen.place
        anchor ??= current
        used.add(current.id)
      }
    }
    const placeLunch = (deadline: number, destination: Place | undefined, report = true) => {
      if (!prefs.breaks || hadLunch || !count) return
      const finishBy = deadline - (leg(current, destination, prefs.mode).minutes ?? 0)
      const meal = lunch(end, finishBy)
      if (meal && canAfford(day, [meal])) {
        day.items.push(meal)
        end = asMinutes(meal.time) + meal.duration
        hadLunch = true
      } else if (report) {
        warnings.push({ key: meal ? 'mealBudgetUnavailable' : 'mealWindowUnavailable', date: day.date })
      }
    }
    if (checkIn && checkInTime !== null) {
      fill(Math.min(checkInTime, cutoff), checkIn, target)
      placeLunch(Math.min(checkInTime, cutoff), checkIn, false)
      day.items.push({ ...itemAt(checkIn, checkInTime), duration: checkInMinutes, locked: true })
      end = checkInTime + checkInMinutes
      current = checkIn
      anchor = current
    }
    fill(cutoff, finalDestination, target)
    placeLunch(cutoff, finalDestination)
    // One nearby afternoon stop can use a long gap left at the end of the day.
    const afternoon = 13 * 60 + 30
    if (count > 0 && prefs.pace !== 'relaxed' && cutoff - Math.max(end, afternoon) >= 90) {
      end = Math.max(end, afternoon)
      fill(cutoff, finalDestination, count + 1)
    }
  }
  for (const id of required) if (!used.has(id)) {
    const place = map.get(id)
    const key = arrivalBlocked.has(id) ? 'arrivalRequiredConflict'
      : place && trip.days.every(day => !inActivitySeason(place, day.date)) ? 'seasonUnavailable' : 'requiredConflict'
    warnings.push({ key, place: id })
  }
  if (!used.size) warnings.push({ key: 'noPlan' })
  if (budgetLimited) warnings.push({ key: 'budgetLimited' })
  if (prefs.budget !== null && cost(trip, map).unknown > 0) warnings.push({ key: 'budgetUnknown' })
  return { trip, warnings, algorithm }
}
export function reviseGeneratedTrip(previous: Trip, generated: Trip, places: Map<string, Place>): Trip {
  const prefs = generated.prefs
  const excluded = new Set(prefs.exclude.filter(id => !previous.prefs.exclude.includes(id)))
  const preserved = new Set(previous.days.flatMap(day => day.items.filter(item => {
    if (item.visit !== 'pending') return true
    if (item.place === privateStayId) return false
    if (item.place === privatePickupId) return Boolean(prefs.pickupPoint)
    return item.locked && (!item.place || !excluded.has(item.place))
  })))
  const preservedPlaces = new Set([...preserved].map(item => item.place).filter(Boolean))
  const previousPlaces = new Map(previous.days.flatMap(day => day.items).filter(item => item.place && !preserved.has(item))
    .map(item => [item.place, item]))
  const reused = new Set<string>()
  const issues = (day: Day) => new Set(constraints({ ...generated, days: [day], prefs: { ...prefs, required: [], budget: null } }, places)
    .filter(({ key }) => ['overlap', 'deadlineConflict', 'hoursConflict', 'seasonUnavailable'].includes(key))
    .map(({ key, place }) => key + ':' + place))
  const days = generated.days.map((day, index) => {
    const fixed = previous.days[index].items.filter(item => preserved.has(item))
    let revised = { ...day, items: [...fixed].sort((a, b) => a.time.localeCompare(b.time)) }
    const candidates = [...day.items].sort((a, b) => Number(b.place === privateStayId) - Number(a.place === privateStayId))
    for (const item of candidates) {
      if (revised.items.length === 30) break
      if (item.place && preservedPlaces.has(item.place)) continue
      const old = previousPlaces.get(item.place)
      const next = old && !reused.has(old.id) ? { ...item, id: old.id, note: old.note } : item
      const candidate = { ...day, items: [...revised.items, next].sort((a, b) => a.time.localeCompare(b.time)) }
      // Keep a requested check-in even when it conflicts with an existing appointment.
      if (fixed.length && item.place !== privateStayId) {
        const baseline = issues(revised)
        if ([...issues(candidate)].some(issue => !baseline.has(issue))) continue
      }
      revised = candidate
      reused.add(next.id)
    }
    return revised
  })
  return { ...previous, prefs, days, weatherChecks: undefined }
}

export function fitDayTimes(day: Day, prefs: Preferences, places: Map<string, Place>, roads: RoadLeg[], fresh = false) {
  const legs = route(day, places, prefs, roads)
  const incoming = new Map(legs.map(segment => [segment.item, segment]))
  const finalLeg = incoming.get('')
  if (legs.some(segment => segment.minutes === null)) return day
  const finishBy = dayDeadline(day.date, prefs) - (finalLeg?.minutes ?? 0)
  let end = fresh ? firstDepartureMinutes : 0
  let changed = false
  const items: Item[] = []
  for (const item of day.items) {
    if (item.visit === 'skipped') {
      items.push(item)
      continue
    }
    const before = asMinutes(item.time)
    const earliest = Math.max(before, end + (incoming.get(item.id)?.minutes ?? 0))
    const place = findPlace(places, item.place)
    const start = place ? openStart(place, day.date, earliest, item.duration, finishBy) : earliest
    if (start === null || (item.place && !place) || start + item.duration > finishBy
      || (item.kind === 'meal' && start !== before && start + item.duration > 14 * 60)
      || (start !== before && (item.visit !== 'pending' || (item.locked && !fresh) || (item.place && privateAnchor(item.place))))) return day
    end = start + item.duration
    if (start === before) items.push(item)
    else {
      changed = true
      items.push({ ...item, time: minutes(start) })
    }
  }
  return changed ? { ...day, items } : day
}

export function constraints(trip: Trip, places: Map<string, Place>, roads: RoadLeg[] | ((day: Day) => RoadLeg[]) = [],
  busArrivalMinutes?: (day: Day) => number | undefined): Warning[] {
  const warnings: Warning[] = []
  const keys = new Set<string>()
  const add = (key: string, place?: string) => {
    const id = key + ':' + place
    if (!keys.has(id)) warnings.push({ key, place })
    keys.add(id)
  }
  for (const id of trip.prefs.required) {
    if (trip.days.some(day => day.items.some(item => item.place === id && item.visit !== 'skipped'))) continue
    const place = places.get(id)
    const dates = trip.days.filter(day => place && inActivitySeason(place, day.date))
    const key = place && dates.length === 0 ? 'seasonUnavailable'
      : place && dates.every(day => windowsFor(place, day.date) && openStart(place, day.date, 0, place.minutes, 1439) === null)
        ? 'requiredHoursConflict' : 'requiredConflict'
    add(key, id)
  }
  for (const day of trip.days) {
    const legs = route(day, places, trip.prefs, typeof roads === 'function' ? roads(day) : roads)
    let end = 0
    for (const item of day.items) {
      if (item.visit === 'skipped') continue
      const place = findPlace(places, item.place)
      const start = asMinutes(item.time)
      const segment = legs.find(leg => leg.item === item.id)
      if (start < end + (segment?.minutes ?? 0)) add('overlap', place?.id)
      end = Math.max(end, start + item.duration)
      if (item.place && !place) add('unknown', item.place)
      if (place?.island || place?.hidden) add('islandConflict', place.id)
      if (place && !privateAnchor(place.id)) {
        const windows = windowsFor(place, day.date)
        if (!windows) add('hoursUnknown', place.id)
        if (!inActivitySeason(place, day.date)) add('seasonUnavailable', place.id)
        else if (windows && openStart(place, day.date, start, item.duration, 1439) !== start) add('hoursConflict', place.id)
      }
      if ((segment?.minutes ?? 0) > 90) add('longLeg', place?.id)
    }
    const arrival = legs.find(leg => !leg.item)
    const endOfPlan = end || (arrival && trip.prefs.dailyAnchors ? 9 * 60 : 0)
    const arrivalMinutes = trip.prefs.mode === 'transit' && arrival ? busArrivalMinutes?.(day) ?? arrival.minutes : arrival?.minutes
    if (endOfPlan + (arrivalMinutes ?? 0) > dayDeadline(day.date, trip.prefs)) add('deadlineConflict', arrival?.from)
  }
  if (cost(trip, places).over) add('budgetConflict')
  return warnings
}

export function replan(original: Trip, input: ReplanInput, places: Place[], quality: Quality = {}, official: OfficialEvidence = {}, weatherPlace?: string) {
  const map = byPlace(places)
  const warnings: Warning[] = []
  const trip = structuredClone(original)
  const fixed = (item: Item) => item.locked || item.visit !== 'pending'
  if (input.preferences) {
    const prefs = { ...input.preferences, start: original.prefs.start }
    if (dateSpan(prefs.start, prefs.end) < 1) return { trip, warnings: [{ key: 'dates' }] }
    const desired = generate(prefs, places.filter(place => isTravelAnchor(place.id) || place.state === (prefs.catalog ?? 'demo')), quality, trip.title, official).trip
    trip.prefs = prefs
    trip.days = desired.days.map((day, i) => {
      const previous = original.days[i]
      const preserved = previous?.items.filter(item => fixed(item) && (
        item.place === privatePickupId ? item.visit === 'done' && Boolean(prefs.pickupPoint)
          : item.place === privateStayId ? item.visit === 'done' && Boolean(prefs.lodging) : true
      )) ?? []
      const newItems = day.items.filter(item => !preserved.some(old => old.place && old.place === item.place))
      return { ...day, items: [...preserved, ...newItems].sort((a, b) => a.time.localeCompare(b.time)) }
    })
    for (const day of original.days.slice(trip.days.length)) {
      if (day.items.some(fixed)) {
        trip.days.push(day)
        trip.prefs.end = day.date
        warnings.push({ key: 'preserveConflict' })
      } else if (trip.prefs.end > original.prefs.end) break
      else if (original.days.slice(trip.days.length).some(later => later.date > day.date && later.items.some(fixed))) {
        trip.days.push({ date: day.date, items: [] })
        trip.prefs.end = day.date
      }
    }
  }
  const day = trip.days[input.day]
  if (!day) return { trip, warnings: [...warnings, { key: 'noPlan' }] }
  const used = new Set(trip.days.flatMap(entry => entry.items.map(item => item.place)))
  const p = trip.prefs
  const limit = dayDeadline(day.date, p)
  let previous = anchorPlace(map, dayAnchors(day.date, p).from)
  let cursor = input.now ? asMinutes(input.now) : 0
  let reduced = false
  day.items = day.items.flatMap((item, index) => {
    const place = findPlace(map, item.place)
    const nextFixed = day.items.slice(index + 1).find(fixed)
    const nextBoundary = nextFixed ? asMinutes(nextFixed.time) : limit
    const affected = (input.trigger === 'rain' && place?.setting === 'outdoor' && (!weatherPlace || weatherPlace === item.place))
      || ((input.trigger === 'closure' || input.trigger === 'crowd') && item.place !== null && item.place === input.place)
    if (fixed(item)) {
      if (affected || (cursor > asMinutes(item.time) && item.visit === 'pending')) warnings.push({ key: 'preserveConflict', place: item.place ?? undefined })
      cursor = Math.max(cursor, asMinutes(item.time) + item.duration)
      previous = place ?? previous
      return [item]
    }
    if (affected && place) {
      const choices = places.filter(candidate => eligible(candidate, p) && candidate.state === place.state && candidate.region === place.region
        && !used.has(candidate.id) && (input.trigger !== 'rain' || candidate.setting === 'indoor'))
        .flatMap(candidate => {
          const move = leg(previous, candidate, p.mode).minutes ?? 0
          const next = findPlace(map, nextFixed?.place ?? p.to ?? p.stay)
          const nextMove = leg(candidate, next, p.mode).minutes ?? 0
          const start = openStart(candidate, day.date, Math.max(cursor + move, asMinutes(item.time)), candidate.minutes, nextBoundary - nextMove)
          return start === null ? [] : [{ candidate, start, rank: score(candidate, p, previous, quality, official, day.date).score }]
        }).sort((a, b) => b.rank - a.rank || a.candidate.id.localeCompare(b.candidate.id))
      const replacement = choices[0]
      if (!replacement) {
        if (input.trigger === 'crowd' && asMinutes(item.time) + 30 + item.duration <= nextBoundary
          && openStart(place, day.date, asMinutes(item.time) + 30, item.duration, nextBoundary) === asMinutes(item.time) + 30) {
          item.time = minutes(asMinutes(item.time) + 30)
          cursor = asMinutes(item.time) + item.duration
          previous = place
          return [item]
        }
        warnings.push({ key: 'replacementMissing', place: place.id })
        return []
      }
      const revised = itemAt(replacement.candidate, replacement.start, 'place', [input.trigger])
      used.add(replacement.candidate.id)
      cursor = replacement.start + revised.duration
      previous = replacement.candidate
      return [revised]
    }
    if (input.trigger === 'fatigue' && place && !reduced) {
      reduced = true
      const start = Math.max(cursor, asMinutes(item.time))
      if (start + 25 > nextBoundary) return []
      const rest = itemAt(null, start, 'rest', ['fatigue'])
      cursor = start + rest.duration
      return [rest]
    }
    const move = leg(previous, place, p.mode).minutes ?? 0
    const earliest = Math.max(cursor + move, asMinutes(item.time) + (input.trigger === 'delay' ? input.delay : 0))
    const start = place ? openStart(place, day.date, earliest, item.duration, nextBoundary) : earliest
    if (start === null || start + item.duration > nextBoundary) {
      warnings.push({ key: 'replacementMissing', place: item.place ?? undefined })
      return []
    }
    cursor = start + item.duration
    previous = place ?? previous
    return [{ ...item, time: minutes(start) }]
  })
  return { trip, warnings: [...warnings, ...constraints(trip, map)] }
}

export function snapshot(trip: Trip, places: Map<string, Place>, selected = trip.days.map((_, i) => i)): Snapshot {
  const days = trip.days.filter((_, index) => selected.includes(index)).map(day => ({
    ...day, items: day.items.filter(item => item.visit !== 'skipped'
      && (!item.place || (!isTravelAnchor(item.place) && item.place !== trip.prefs.stay))),
  }))
  const clean = days.map(day => day.items.map(({ place, kind, time, duration }) => ({ place, kind, time, duration })))
  const ids = clean.flatMap(day => day.flatMap(item => item.place ? [item.place] : []))
  return {
    catalog: ids.length && ids.every(id => places.get(id)?.state === 'verified') ? 'verified' : undefined,
    title: trip.title, days: clean, party: trip.prefs.party, size: trip.prefs.size, mode: trip.prefs.mode,
    regions: [...new Set(ids.flatMap(id => { const place = places.get(id); return place ? [place.region] : [] }))],
    cost: cost({ ...trip, days, prefs: { ...trip.prefs, from: null, to: null, stay: null, lodging: undefined, returnPoint: undefined, departurePoint: undefined, pickupPoint: undefined, checkInAt: undefined, extra: 0 } }, places).total,
  }
}
export function copySnapshot(data: Snapshot, prefs: Preferences, source: string | null) {
  const start = localDate()
  const trip = blank({ ...prefs, start, end: addDays(start, data.days.length - 1), party: data.party, size: data.size, mode: data.mode, catalog: data.catalog }, data.title, 'copied')
  trip.sourcePost = source
  trip.days.forEach((day, index) => {
    day.items = data.days[index].map(item => ({ ...itemAt(null, asMinutes(item.time), item.kind), ...item }))
  })
  return trip
}
export function adjustedRating(sum: number, n: number, prior = 3.5, mass = 5) {
  return (sum + mass * prior) / (n + mass)
}

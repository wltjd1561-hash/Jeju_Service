import { asMinutes, minutes, type Day, type Item, type Place, type Trip, type WeatherDecision, type WeatherEvidence } from '../domain/model'
import { byPlace, constraints, cost, eligible, haversine, itemAt, route, windowsFor } from '../domain/planning'
import { jejuGrid, weatherRisk, withinForecastWindow, type ForecastLookup } from './forecast'

type Reading = Pick<WeatherDecision, 'risk' | 'evidence'>
type Visit = { day: Day; item: Item; place: Place }

async function assess(place: Place, date: string, item: Item, lookup: ForecastLookup): Promise<Reading | null> {
  const start = asMinutes(item.time)
  const firstHour = Math.floor(start / 60) * 60
  const hours: Promise<WeatherEvidence | null>[] = []
  for (let hour = firstHour; hour < Math.min(start + item.duration, 1440); hour += 60)
    hours.push(lookup(place, date, minutes(hour)))
  const readings = await Promise.all(hours)
  const risky = readings.find(value => value && weatherRisk(value))
  if (risky) {
    const rain = risky.precipitation !== null && risky.precipitation !== '0'
    const wind = (risky.wind ?? 0) >= 10
    return { evidence: risky, risk: wind ? (rain ? 'rainWind' : 'wind') : 'rain' }
  }
  const first = readings[0]
  if (first && readings.every(value => value?.precipitation === '0' && value.wind !== null))
    return { evidence: first, risk: 'clear' }
  return null
}

const resultFor = (item: Item, place: string): WeatherDecision['result'] =>
  ({ id: item.id, place, time: item.time, duration: item.duration })
const blockedTimes = new Set(['overlap', 'hoursConflict', 'seasonUnavailable', 'deadlineConflict', 'islandConflict', 'unknown'])

export async function weatherPlan(base: Trip, places: Place[], lookup: ForecastLookup, now = new Date()): Promise<Trip> {
  if (base.prefs.catalog !== 'verified') return base
  const map = byPlace(places)
  const grids = new Set<string>()
  const visits: Visit[] = []
  for (const day of base.days) for (const item of day.items) {
    if (item.visit !== 'pending' || visits.length === 56) continue
    const place = item.place ? map.get(item.place) : undefined
    if (!place || place.state !== 'verified' || !['outdoor', 'mixed'].includes(place.setting)
      || !withinForecastWindow(day.date, item.time, now)) continue
    const visitAt = new Date(day.date + 'T' + item.time + ':00+09:00')
    if (visitAt < now) continue
    const { nx, ny } = jejuGrid(place)
    const grid = nx + ':' + ny
    if (!grids.has(grid) && grids.size >= 8) continue
    grids.add(grid)
    visits.push({ day, item, place })
  }
  const readings = await Promise.all(visits.map(({ day, item, place }) => assess(place, day.date, item, lookup)))
  if (!readings.some(Boolean)) return base

  let trip = base
  const checks: WeatherDecision[] = []
  const copyDay = (day: Day, items: Item[]) => ({
    ...trip, days: trip.days.map(existing => existing.date === day.date ? { ...existing, items } : existing),
  })
  function fits(candidate: Trip, date: string) {
    const day = candidate.days.find(day => day.date === date)!
    const prefs = candidate.prefs
    const max = prefs.mode === 'walk' ? 75 : prefs.mode === 'car' && prefs.driving === 'beginner' ? 60 : 105
    if (route(day, map, prefs).some(segment => segment.minutes !== null && segment.minutes > max)) return false
    if (constraints({ ...candidate, days: [day], prefs: { ...prefs, budget: null, required: [] } }, map)
      .some(warning => blockedTimes.has(warning.key))) return false
    const proposed = cost(candidate, map)
    return prefs.budget === null || (!proposed.over && proposed.unknown <= cost(trip, map).unknown)
  }
  const protectedStop = (item: Item) => item.locked || item.visit !== 'pending' || Boolean(item.place && trip.prefs.required.includes(item.place))

  for (const [index, { day, item, place }] of visits.entries()) {
    const reading = readings[index]
    if (!reading) continue
    const current = trip.days.find(entry => entry.date === day.date)!
    const decision: WeatherDecision = { date: day.date, place: place.id, time: item.time, ...reading,
      action: 'kept', result: resultFor(item, place.id) }
    checks.push(decision)
    if (reading.risk === 'clear') continue
    if (protectedStop(item)) {
      decision.action = 'protected'
      continue
    }

    // Swap with a later indoor stop only when the new outdoor time is fully covered and clear.
    for (const later of current.items) {
      const indoor = later.place ? map.get(later.place) : undefined
      if (later.time <= item.time || protectedStop(later) || !indoor || indoor.setting !== 'indoor'
        || !windowsFor(indoor, day.date)?.length || !windowsFor(place, day.date)?.length) continue
      const moved = { ...item, time: later.time }
      const earlier = { ...later, time: item.time }
      const swapped = copyDay(current, current.items.map(entry => entry.id === item.id ? earlier : entry.id === later.id ? moved : entry))
      if (!fits(swapped, day.date)) continue
      const laterForecast = await assess(place, day.date, moved, lookup)
      if (laterForecast?.risk !== 'clear') continue
      trip = swapped
      decision.action = 'rescheduled'
      decision.result = resultFor(moved, place.id)
      decision.swapped = resultFor(earlier, indoor.id)
      decision.laterEvidence = laterForecast.evidence
      break
    }
    if (decision.action === 'rescheduled') continue

    const used = new Set(trip.days.flatMap(entry => entry.items.map(stop => stop.place)))
    const alternatives = places.filter(candidate => candidate.state === 'verified' && candidate.setting === 'indoor'
      && candidate.region === place.region && !used.has(candidate.id) && !base.days.some(entry => entry.items.some(stop => stop.place === candidate.id))
      && eligible(candidate, trip.prefs) && windowsFor(candidate, day.date)?.length)
      .map(candidate => ({ candidate, distance: haversine(place, candidate) }))
      .sort((a, b) => a.distance - b.distance || a.candidate.id.localeCompare(b.candidate.id))
    for (const { candidate } of alternatives) {
      const replacement = itemAt(candidate, asMinutes(item.time), 'place', ['weatherIndoor'])
      const updated = copyDay(current, current.items.map(entry => entry.id === item.id ? replacement : entry))
      if (!fits(updated, day.date)) continue
      trip = updated
      decision.action = 'substituted'
      decision.result = resultFor(replacement, candidate.id)
      break
    }
  }
  return { ...trip, weatherChecks: checks }
}

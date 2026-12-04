import { addDays, defaultPrefs, modes, parties, regions, type Place } from '../domain/model'
import { byPlace, generate, replan, totals } from '../domain/planning'
import type { Store } from './store'

export function seedAnalytics(store: Store, places: Place[]) {
  const catalog = byPlace(places)
  for (let index = 0; index < 24; index++) {
    const defaults = defaultPrefs()
    const prefs = {
      ...defaults, region: regions[index % 4], mode: modes[index % 3], party: parties[Math.floor(index / 3) % 4],
      interests: index % 2 === 0 ? ['nature' as const, 'beach' as const] : ['culture' as const, 'indoor' as const],
      end: addDays(defaults.start, index % 3), consent: true,
    }
    const id = 'seed-plan-' + index
    const { trip } = generate(prefs, places, {}, '제주 여행 · 시연')
    const regionList = trip.days.flatMap(day => day.items.flatMap(item => {
      const place = item.place ? catalog.get(item.place) : undefined
      return place ? [place.region] : []
    }))
    const data = {
      demoFixture: true, party: prefs.party, mode: prefs.mode, interests: prefs.interests,
      days: trip.days.length, regions: regionList, ...totals(trip, catalog),
    }
    store.event('generation:' + id, 'generate', id, data)
    if (index >= 12) continue
    const saved = store.putTrip({ ...trip, id, run: id }, 'demo-a')
    store.event('saved:' + id, 'planSaved', id)
    store.event('trip:' + id, 'trip', id, data)
    if (index >= 8) continue
    store.event('replan:' + id, 'replan', id, data)
    if (index >= 4) continue
    const change = replan(saved, { trigger: 'rain', day: 0, delay: 30, place: null, now: null }, places)
    store.putTrip(change.trip, 'demo-a', saved)
    store.event('apply:' + id, 'apply', id)
  }
}

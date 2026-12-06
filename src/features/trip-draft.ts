import { asMinutes, defaultPrefs, tripSchema, type Place, type Trip } from '../domain/model'
import { blank, itemAt } from '../domain/planning'
import { readLocal } from '../app/api'

const legacyKey = 'jeju.tripDraft'
const prefix = 'jeju.tripDraft.'
function readDraft(key: string) {
  const raw = readLocal<Trip | null>(key, null)
  if (!raw || typeof raw.title !== 'string' || raw.title.length > 100) return null
  const validated = tripSchema.safeParse({ ...raw, title: raw.title.trim() || 'Draft' })
  return validated.success && validated.data.revision === 0 ? { ...validated.data, title: raw.title } : null
}
export function listDrafts(): Trip[] {
  const legacy = readDraft(legacyKey)
  const drafts = new Map(legacy ? [[legacy.id, legacy]] : [])
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(prefix)) continue
      const draft = readDraft(key)
      if (draft) drafts.set(draft.id, draft)
    }
  } catch { /* Browser storage may be unavailable. */ }
  return [...drafts.values()].sort((a, b) => b.updated.localeCompare(a.updated))
}
export function savedDraft(id?: string) {
  if (!id) return listDrafts()[0] ?? null
  const legacy = readDraft(legacyKey)
  return readDraft(prefix + id) ?? (legacy?.id === id ? legacy : null)
}
export function saveDraft(trip: Trip) {
  if (trip.revision !== 0 || !tripSchema.safeParse({ ...trip, title: trip.title.trim() || 'Draft' }).success) return false
  try {
    window.localStorage.setItem(prefix + trip.id, JSON.stringify({ ...trip, updated: new Date().toISOString() }))
    return true
  } catch { return false }
}
export function clearDraft(id: string) {
  try {
    window.localStorage.removeItem(prefix + id)
    if (readDraft(legacyKey)?.id === id) window.localStorage.removeItem(legacyKey)
  } catch { /* Browser storage may be unavailable. */ }
}
export const draftPath = (id: string) => '/trips/new?draft=1&id=' + encodeURIComponent(id)

export function addToDraft(trip: Trip, index: number, place: Place): Trip {
  const next = structuredClone(trip)
  const day = next.days[index]
  if (!day || day.items.length >= 30) return trip
  if (!next.days.some(value => value.items.some(item => item.place))) next.prefs.catalog = place.state
  const previous = day.items.at(-1)
  const start = previous ? asMinutes(previous.time) + previous.duration + 25 : 9 * 60
  day.items.push(itemAt(place, start))
  return next
}

export function newManualDraft(title: string, place?: Place) {
  const prefs = defaultPrefs()
  const trip = blank({ ...prefs, end: prefs.start }, title)
  return place ? addToDraft(trip, 0, place) : trip
}

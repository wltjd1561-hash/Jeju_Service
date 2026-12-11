import { asMinutes, defaultPrefs, tripSchema, type Place, type Trip } from '../domain/model'
import { blank, itemAt } from '../domain/planning'
import { readLocal } from '../app/api'

const legacyKey = 'jeju.tripDraft'
const prefix = 'jeju.tripDraft.'
// Keep only the ID of a removed draft so a stale browser history entry cannot restore it.
const removedDraft = 'null'
export function draftWasRemoved(id: string) {
  try { return window.localStorage.getItem(prefix + id) === removedDraft } catch { return false }
}
function readDraft(key: string) {
  const raw = readLocal<Trip | null>(key, null)
  if (!raw || typeof raw.title !== 'string' || raw.title.length > 100) return null
  const validated = tripSchema.safeParse({ ...raw, title: raw.title.trim() || 'Draft' })
  return validated.success && validated.data.revision === 0 ? { ...validated.data, title: raw.title } : null
}
export function listDrafts(): Trip[] {
  const legacy = readDraft(legacyKey)
  const drafts = new Map(legacy && !draftWasRemoved(legacy.id) ? [[legacy.id, legacy]] : [])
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
  if (draftWasRemoved(id)) return null
  const legacy = readDraft(legacyKey)
  return readDraft(prefix + id) ?? (legacy?.id === id ? legacy : null)
}
export function saveDraft(trip: Trip) {
  if (trip.revision !== 0 || draftWasRemoved(trip.id) || !tripSchema.safeParse({ ...trip, title: trip.title.trim() || 'Draft' }).success) return false
  try {
    window.localStorage.setItem(prefix + trip.id, JSON.stringify({ ...trip, updated: new Date().toISOString() }))
    return true
  } catch { return false }
}
export function clearDraft(id: string) {
  try {
    window.localStorage.setItem(prefix + id, removedDraft)
    if (readDraft(legacyKey)?.id === id) window.localStorage.removeItem(legacyKey)
    return true
  } catch { return false }
}
export const draftPath = (id: string) => '/trips/new?draft=1&id=' + encodeURIComponent(id)

export function addToDraft(trip: Trip, index: number, place: Place): Trip {
  const day = trip.days[index]
  if (!day || day.items.length >= 30) return trip
  const lastEnd = day.items.reduce((end, item) => Math.max(end, asMinutes(item.time) + item.duration), 0)
  const start = day.items.length ? lastEnd + 25 : 9 * 60
  if (start + place.minutes > 24 * 60) return trip

  const next = structuredClone(trip)
  if (!next.days.some(value => value.items.some(item => item.place))) next.prefs.catalog = place.state
  next.days[index].items.push(itemAt(place, start))
  return next
}

export function newManualDraft(title: string, place?: Place) {
  const prefs = defaultPrefs()
  const trip = blank({ ...prefs, end: prefs.start }, title)
  return place ? addToDraft(trip, 0, place) : trip
}

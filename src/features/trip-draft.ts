import { asMinutes, type Place, type Trip } from '../domain/model'
import { itemAt } from '../domain/planning'
import { readLocal } from '../app/api'

export const draftKey = 'jeju.tripDraft'
export const savedDraft = () => readLocal<Trip | null>(draftKey, null)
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

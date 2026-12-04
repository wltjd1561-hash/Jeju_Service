import type { Place } from './model'

export const regions = ['east', 'west', 'south', 'north'] as const
export const byPlace = (places: Place[]) => new Map(places.map(place => [place.id, place]))

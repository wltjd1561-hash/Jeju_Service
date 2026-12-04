import type { Place } from './model'

export const regions = ['east', 'west', 'south', 'north'] as const
export const byPlace = (places: Place[]) => new Map(places.map(place => [place.id, place]))

export const nameTerms = (place: Place) => [...Object.values(place.names), ...(place.aliases ?? [])]
export const searchTerm = (value: string) => value.normalize('NFKC').trim().toLowerCase()

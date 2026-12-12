import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { localDate } from '../src/domain/model'
import { loadVerifiedData } from '../src/server/public-data'
import { Store } from '../src/server/store'
import { tourApiFeeLookup, tourApiFeeSource } from '../src/server/tourapi-fees'

const sample = ['osm-way-290489123', 'osm-way-375190745', 'osm-node-2499083607',
  'jto-3117', 'museum-395c5e879b01c7a', 'osm-way-375882010']
const key = process.env.TOUR_API_KEY?.trim()

async function main() {
  const { values, positionals } = parseArgs({ options: { out: { type: 'string' } }, allowPositionals: true })
  const ids = [...new Set(positionals.length ? positionals : sample)]
  if (!key) throw Error('TOUR_API_KEY is missing. Use the Decoding key from the Public Data Portal.')
  if (ids.length > 20) throw Error('Pass up to 20 verified place IDs.')
  const store = new Store(':memory:')
  try {
    loadVerifiedData(store)
    const catalog = new Map(store.places().filter(place => place.state === 'verified').map(place => [place.id, place]))
    const places = ids.map(id => {
      const place = catalog.get(id)
      if (!place) throw Error('Unknown or hidden verified place ID.')
      return place
    })
    const lookup = tourApiFeeLookup(key)
    const results = []
    for (const place of places) results.push(await lookup(place))
    const report = JSON.stringify({ checked: localDate(), source: tourApiFeeSource, results }, null, 2)
    if (values.out === undefined) console.log(report)
    else {
      try { writeFileSync(values.out, report + '\n', { encoding: 'utf8', flag: 'wx' }) }
      catch { throw Error('Could not save the report. Choose a new filename in a writable folder.') }
      console.log('TourAPI UTF-8 report saved.')
    }
  } finally { store.db.close() }
}

main().catch(error => {
  // Only known messages are safe to print because providers use query-string credentials.
  const message = error instanceof Error ? error.message : ''
  console.error(/^(?:TOUR_API_KEY is missing|Pass up to 20|Unknown or hidden|Could not save the report|TourAPI (?:locationBasedList2|detailIntro2|detailInfo2|detail):)/.test(message)
    ? message : 'TourAPI check failed.')
  process.exitCode = 1
})

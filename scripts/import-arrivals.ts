import { readFileSync, statSync } from 'node:fs'
import { arrivalCadences, type ArrivalCadence } from '../src/domain/arrivals'
import { flagArrivalFailure, importArrivalCsv, parseArrivalCsv, seedArrivalSnapshot } from '../src/server/arrivals'
import { configuration } from '../src/server/config'
import { Store } from '../src/server/store'

const [kind, file, option, ...extra] = process.argv.slice(2)
const cadence = arrivalCadences.find(value => value === kind)
const failed = file === '--failed'
if (!cadence || !file || extra.length || (failed ? option !== undefined : option !== undefined && option !== '--apply'))
  throw Error('Usage: import:arrivals -- daily|monthly official.csv [--apply], or daily|monthly --failed')

function officialFile(path: string) {
  const info = statSync(path)
  if (!info.isFile() || info.size > 2_000_000) throw Error('Expected a CSV file of up to 2 MB.')
  return readFileSync(path)
}

function apply(cadence: ArrivalCadence) {
  const config = configuration()
  const store = new Store(config.database)
  try {
    if (config.production && (store.one("SELECT 1 FROM sources WHERE id='fixture-seed'") || store.one('SELECT 1 FROM users WHERE fixture=1')))
      throw Error('A demo database cannot be used in production.')
    seedArrivalSnapshot(store)
    if (failed) {
      flagArrivalFailure(store, cadence)
      console.log({ cadence, state: 'failed' })
    } else {
      let bytes: Buffer
      try { bytes = officialFile(file) }
      catch (error) { flagArrivalFailure(store, cadence); throw error }
      console.log({ cadence, ...importArrivalCsv(store, cadence, bytes) })
    }
  } finally { store.db.close() }
}

if (failed || option === '--apply') apply(cadence)
else {
  const rows = parseArrivalCsv(officialFile(file), cadence)
  console.log({ cadence, count: rows.length, latest: rows.at(-1)!.period, dryRun: true })
}

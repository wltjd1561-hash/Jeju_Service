import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { configuration } from '../src/server/config'
import { Store, json } from '../src/server/store'
import { placeSchema, statSchema } from '../src/domain/model'

const [kind, path, ...options] = process.argv.slice(2)
if (!['places', 'stats'].includes(kind) || !path) throw new Error('Usage: import:places|import:stats -- file.json [--apply]')
const raw = readFileSync(path)
const rows: unknown = JSON.parse(raw.toString('utf8'))
if (!Array.isArray(rows) || rows.length > 100000) throw new Error('Expected a JSON array of up to 100,000 normalized records.')
const output = new Map()
const entities = new Set<string>()
let errors = 0
for (const [index, row] of rows.entries()) {
  const parsed = (kind === 'places' ? placeSchema : statSchema).safeParse(row)
  if (!parsed.success || ('state' in parsed.data && (parsed.data.state !== 'verified' || !parsed.data.rights))) {
    console.error('Invalid row ' + (index + 1))
    errors++
  } else {
    const data = parsed.data
    const natural = 'names' in data
      ? data.source + '|' + (data.sourceId || [data.names.ko.normalize('NFKC'), data.lat.toFixed(4), data.lng.toFixed(4)].join('|'))
      : [data.source, data.series, data.metric, data.unit, data.region, data.placeId, data.audience, data.start, data.end].join('|')
    if (output.has(data.id) || entities.has(natural)) console.warn('Duplicate row ' + (index + 1))
    else {
      output.set(data.id, data)
      entities.add(natural)
    }
  }
}
console.log({ rows: rows.length, valid: output.size, errors, dryRun: !options.includes('--apply') })
if (errors) process.exitCode = 1
if (!errors && options.includes('--apply')) {
  const config = configuration()
  const store = new Store(config.database)
  if (config.production && (store.one("SELECT 1 FROM sources WHERE id='fixture-seed'") || store.one('SELECT 1 FROM users WHERE fixture=1'))) {
    store.db.close()
    throw Error('A demo database cannot be used in production.')
  }
  if (!config.production) store.seed()
  store.tx(() => {
    for (const row of output.values()) {
      if (kind === 'places') {
        const existing = store.one('SELECT document FROM places WHERE id=?', row.id)
        if (existing && JSON.parse(String(existing.document)).state === 'demo') throw new Error('Cannot overwrite demo place ' + row.id)
        store.upsertPlace(row)
      } else store.upsertStat(row)
    }
    const checksum = createHash('sha256').update(raw).digest('hex')
    store.run('INSERT OR IGNORE INTO sources VALUES(?,?)', checksum, json({ kind, checksum, rows: output.size, updated: new Date().toISOString() }))
  })
  store.db.close()
}

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { arrivalCadences, arrivalSources, type ArrivalCadence, type ArrivalCount, type ArrivalSeries, type TourismArrivals } from '../domain/arrivals'
import { localDate } from '../domain/model'
import type { Store } from './store'

const columns = {
  daily: ['기준일자', '내국인방문객수', '외국인방문객수', '전체방문객수'],
  monthly: ['기준연월', '내국인입도관광객수', '외국인입도관광객수', '전체입도관광객수'],
} as const
const countSchema = z.number().int().nonnegative().max(100_000_000)
const arrivalSchema = z.object({ period: z.string(), domestic: countSchema, international: countSchema, total: countSchema })
  .refine(row => row.domestic + row.international === row.total)
const snapshotSchema = z.object({ verifiedAt: z.iso.datetime(), daily: z.array(arrivalSchema), monthly: z.array(arrivalSchema) })

// The official table exports dates and counts only. Quoted commas are accepted; multiline cells are not part of this format.
function cells(line: string) {
  const parser = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(?=,|$)/gy
  const values: string[] = []
  let cursor = 0
  do {
    parser.lastIndex = cursor
    const match = parser.exec(line)
    if (!match) throw Error('Invalid CSV quoting.')
    values.push((match[1]?.replaceAll('""', '"') ?? match[2]).trim())
    cursor = parser.lastIndex + 1
  } while (cursor <= line.length)
  return values
}

function periodFor(value: string, cadence: ArrivalCadence, today: string) {
  const input = value.trim().replace(/[./]/g, '-')
  const pattern = cadence === 'daily' ? /^\d{4}-?\d{2}-?\d{2}$/ : /^\d{4}-?\d{2}$/
  if (!pattern.test(input)) throw Error('Invalid date or month.')
  const digits = input.replaceAll('-', '')
  const month = digits.slice(0, 4) + '-' + digits.slice(4, 6)
  const period = cadence === 'daily' ? month + '-' + digits.slice(6) : month
  const date = cadence === 'daily' ? period : period + '-01'
  const parsed = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== date
    || date > today || date < (cadence === 'daily' ? '2013-01-01' : '2001-01-01')
    || (cadence === 'monthly' && month >= today.slice(0, 7))) throw Error('Date is outside the published series.')
  return period
}

function count(value: string) {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value)) throw Error('Invalid count.')
  return Number(value.replaceAll(',', ''))
}

export function parseArrivalCsv(raw: Uint8Array, cadence: ArrivalCadence, now = new Date()): ArrivalCount[] {
  if (raw.length > 2_000_000) throw Error('CSV exceeds 2 MB.')
  let input: string
  try { input = new TextDecoder('utf-8', { fatal: true }).decode(raw) }
  catch { input = new TextDecoder('euc-kr', { fatal: true }).decode(raw) }
  const [header, ...lines] = input.split(/\r?\n/).filter(line => line.trim())
  if (!header || !lines.length || lines.length > 20_000) throw Error('CSV must contain a header and 1 to 20,000 records.')
  const names = cells(header).map(name => name.normalize('NFKC').replace(/\s+|\(YYYYMMDD\)|\(YYYYMM\)/gi, ''))
  const positions = columns[cadence].map(name => names.indexOf(name))
  if (new Set(names).size !== names.length || positions.some(index => index < 0)) throw Error('CSV headers do not match the official ' + cadence + ' series.')
  const today = localDate(now)
  const seen = new Set<string>()
  return lines.map((line, index) => {
    try {
      const fields = cells(line)
      if (fields.length !== names.length) throw Error('Incorrect number of columns.')
      const [date, domestic, international, total] = positions.map(position => fields[position])
      const row = arrivalSchema.safeParse({
        period: periodFor(date, cadence, today), domestic: count(domestic), international: count(international), total: count(total),
      })
      if (!row.success) throw Error('Published total must equal domestic plus international arrivals.')
      if (seen.has(row.data.period)) throw Error('Duplicate period.')
      seen.add(row.data.period)
      return row.data
    } catch (error) { throw Error('CSV record ' + (index + 2) + ': ' + (error as Error).message) }
  }).sort((a, b) => a.period.localeCompare(b.period))
}

function publish(store: Store, cadence: ArrivalCadence, rows: ArrivalCount[], method: 'snapshot' | 'csv', verifiedAt: string, checksum: string | null) {
  const insert = store.db.prepare(`INSERT INTO tourism_arrivals VALUES(?,?,?,?,?)
    ON CONFLICT(cadence,period) DO UPDATE SET domestic=excluded.domestic, international=excluded.international, total=excluded.total`)
  for (const row of rows) insert.run(cadence, row.period, row.domestic, row.international, row.total)
  store.run(`INSERT INTO tourism_arrival_refresh VALUES(?,?,?,?,0,?)
    ON CONFLICT(cadence) DO UPDATE SET method=excluded.method, verified_at=excluded.verified_at,
    attempted_at=excluded.attempted_at, failed=0, checksum=excluded.checksum`,
  cadence, method, verifiedAt, method === 'csv' ? verifiedAt : null, checksum)
}

export function seedArrivalSnapshot(store: Store) {
  const missing = arrivalCadences.filter(cadence => !store.one('SELECT 1 FROM tourism_arrivals WHERE cadence=? LIMIT 1', cadence))
  if (!missing.length) return
  const snapshot = snapshotSchema.parse(JSON.parse(readFileSync(new URL('../../data/official/jeju-arrivals.json', import.meta.url), 'utf8')))
  store.tx(() => {
    for (const cadence of missing) {
      if (!store.one('SELECT 1 FROM tourism_arrivals WHERE cadence=? LIMIT 1', cadence))
        publish(store, cadence, snapshot[cadence], 'snapshot', snapshot.verifiedAt, null)
    }
  })
}

export function flagArrivalFailure(store: Store, cadence: ArrivalCadence, now = new Date()) {
  store.run(`INSERT INTO tourism_arrival_refresh (cadence, attempted_at, failed) VALUES(?,?,1)
    ON CONFLICT(cadence) DO UPDATE SET attempted_at=excluded.attempted_at, failed=1`, cadence, now.toISOString())
}

export function importArrivalCsv(store: Store, cadence: ArrivalCadence, raw: Uint8Array, now = new Date()) {
  try {
    const rows = parseArrivalCsv(raw, cadence, now)
    const checksum = createHash('sha256').update(raw).digest('hex')
    store.tx(() => {
      const prior = store.one('SELECT max(period) AS latest FROM tourism_arrivals WHERE cadence=?', cadence)?.latest
      if (typeof prior === 'string' && rows.at(-1)!.period < prior) throw Error('CSV ends before the current published period.')
      publish(store, cadence, rows, 'csv', now.toISOString(), checksum)
    })
    return { count: rows.length, latest: rows.at(-1)!.period, checksum }
  } catch (error) {
    flagArrivalFailure(store, cadence, now)
    throw error
  }
}

export function readArrivals(store: Store, now = new Date()): TourismArrivals {
  const today = localDate(now)
  function series(cadence: ArrivalCadence): ArrivalSeries {
    const rowQuery = 'SELECT period, domestic, international, total FROM tourism_arrivals WHERE cadence=?'
    const rows = store.all(rowQuery + (cadence === 'daily' ? ' ORDER BY period DESC LIMIT 1' : ' ORDER BY period'),
      cadence).map(row => arrivalSchema.parse(row))
    const refresh = store.one('SELECT * FROM tourism_arrival_refresh WHERE cadence=?', cadence)
    const period = rows.at(-1)?.period
    const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7))
    const dailyGap = cadence === 'daily' && period ? (Date.parse(today) - Date.parse(period)) / 86400000 : 0
    const pending = period && (cadence === 'daily' ? dailyGap > 1 : monthIndex(today) - monthIndex(period) > 3)
    return { rows, source: arrivalSources[cadence],
      state: refresh?.failed === 1 ? 'failed' : !period ? 'unavailable' : pending ? 'pending' : 'verified',
      method: refresh?.method === 'csv' || refresh?.method === 'snapshot' ? refresh.method : null,
      verifiedAt: typeof refresh?.verified_at === 'string' ? refresh.verified_at : null,
      attemptedAt: typeof refresh?.attempted_at === 'string' ? refresh.attempted_at : null,
    }
  }
  return { daily: series('daily'), monthly: series('monthly') }
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '../src/server/store'
import { flagArrivalFailure, importArrivalCsv, parseArrivalCsv, readArrivals, seedArrivalSnapshot } from '../src/server/arrivals'

const now = new Date('2026-12-05T06:00:00Z')
const dailyHeader = '기준일자(YYYYMMDD),내국인방문객수,외국인방문객수,전체방문객수'
const monthlyHeader = '기준연월,내국인 입도 관광객수,외국인 입도 관광객수,전체 입도 관광객수'
const daily = (entries: string) => Buffer.from('\ufeff' + dailyHeader + '\r\n' + entries)
const monthly = (entries: string) => Buffer.from(monthlyHeader + '\n' + entries)

test('official CSV columns separate provisional days from confirmed months', () => {
  assert.deepEqual(parseArrivalCsv(daily('20261204,"27,777","4,855","32,632"'), 'daily', now), [
    { period: '2026-12-04', domestic: 27777, international: 4855, total: 32632 },
  ])
  assert.equal(parseArrivalCsv(monthly('202609,869953,253386,1123339'), 'monthly', now)[0].period, '2026-09')
  assert.throws(() => parseArrivalCsv(monthly('202609,5,8,13'), 'daily', now), /headers/)
  assert.throws(() => parseArrivalCsv(daily('20261204,5,8,12'), 'daily', now), /total/)
  assert.throws(() => parseArrivalCsv(daily('20261131,5,8,13'), 'daily', now), /Date/)
  assert.throws(() => parseArrivalCsv(daily('20261206,5,8,13'), 'daily', now), /Date/)
  assert.throws(() => parseArrivalCsv(monthly('202612,5,8,13'), 'monthly', now), /Date/)
  assert.throws(() => parseArrivalCsv(daily('20261204,5,8,13\n20261204,5,8,13'), 'daily', now), /Duplicate/)
  assert.throws(() => parseArrivalCsv(daily('20261204,"5,8,13'), 'daily', now), /quoting/)
})

test('migration and failed refresh retain verified figures and existing user data', () => {
  const folder = mkdtempSync(join(tmpdir(), 'jeju-arrivals-'))
  const database = join(folder, 'app.sqlite')
  try {
    const old = new DatabaseSync(database)
    old.exec(readFileSync(new URL('../db/001.sql', import.meta.url), 'utf8'))
    old.exec("PRAGMA user_version=1; INSERT INTO users VALUES('prior','prior@example.test','synthetic','Prior','member','ko',0);")
    old.close()
    let store = new Store(database)
    try {
      seedArrivalSnapshot(store)
      const baseline = readArrivals(store, now)
      assert.equal(baseline.daily.rows[0].total, 32632)
      assert.equal(baseline.monthly.rows.at(-1)?.period, '2026-09')
      assert.equal(baseline.monthly.rows.length, 10)
      assert.equal(baseline.daily.method, 'snapshot')
      assert.equal(readArrivals(store, new Date('2026-12-08T06:00:00Z')).daily.state, 'pending')
      const time = new Date('2026-12-05T06:10:00Z')
      const imported = importArrivalCsv(store, 'daily', daily('20261205,10,20,30'), time)
      assert.equal(imported.latest, '2026-12-05')
      const before = readArrivals(store, now)
      assert.throws(() => importArrivalCsv(store, 'daily', daily('20261205,13,20,30'), now))
      assert.throws(() => importArrivalCsv(store, 'daily', daily('20261204,10,20,30'), now), /current published period/)
      flagArrivalFailure(store, 'monthly', now)
      store.db.close()
      store = new Store(database)
      seedArrivalSnapshot(store)
      const after = readArrivals(store, now)
      assert.deepEqual(after.daily.rows, before.daily.rows)
      assert.equal(after.daily.verifiedAt, time.toISOString())
      assert.equal(after.daily.attemptedAt, now.toISOString())
      assert.equal(after.daily.state, 'failed')
      assert.equal(after.daily.method, 'csv')
      assert.deepEqual(after.monthly.rows, baseline.monthly.rows)
      assert.equal(after.monthly.state, 'failed')
      assert.equal(store.one('SELECT id FROM users WHERE id=?', 'prior')?.id, 'prior')
      importArrivalCsv(store, 'daily', daily('20261205,20,20,40'), time)
      assert.equal(readArrivals(store, now).daily.state, 'verified')
      assert.equal(readArrivals(store, now).daily.rows[0].total, 40)
      const periods = Array.from({ length: 16 }, (_, index) => new Date(Date.UTC(2025, 5 + index, 1)).toISOString().slice(0, 7))
      const exported = periods.filter(period => period !== '2025-10')
      importArrivalCsv(store, 'monthly', monthly(exported.map(period => period + ',10,20,30').join('\n')), now)
      assert.deepEqual(readArrivals(store, now).monthly.rows.map(row => row.period), exported)
    } finally { store.db.close() }
  } finally { rmSync(folder, { recursive: true, force: true }) }
})

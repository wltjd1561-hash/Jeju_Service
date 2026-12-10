import { nameTerms, searchTerm } from '../domain/catalog'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto'
import { seedAnalytics } from './seed-analytics'
import { fixturePlaces } from '../../data/fixtures/places'
import { adjustedRating, byPlace, generate, snapshot, type Quality } from '../domain/planning'
import { addDays, anchorReferenceSchema, defaultPrefs, ratingSchema, type Place, type Trip, type Post, type Review, type Comment, type SessionUser, type Snapshot, type TourismStat } from '../domain/model'

type Cell = string | number | bigint | null | Uint8Array
type Row = Record<string, Cell>
export const json = JSON.stringify
export const parse = <T>(value: Cell): T => JSON.parse(String(value)) as T
export function readTripDocument(document: Cell): Trip {
  const trip = parse<Trip>(document)
  const { lodging, returnPoint } = trip.prefs
  if (lodging) trip.prefs.lodging = anchorReferenceSchema.parse(lodging)
  if (returnPoint) trip.prefs.returnPoint = anchorReferenceSchema.parse(returnPoint)
  return trip
}
export const stamp = () => new Date().toISOString()
export const token = () => randomBytes(32).toString('base64url')
export const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export const password = (secret: string, salt = randomBytes(16).toString('hex')) => salt + '.' + scryptSync(secret, salt, 64).toString('hex')
export function matches(secret: string, stored: string) {
  return timingSafeEqual(Buffer.from(password(secret, stored.split('.')[0])), Buffer.from(stored))
}
export const demoProfiles = [
  { id: 'demo-a', email: 'traveler@example.test', nickname: '제주산책', role: 'member' },
  { id: 'demo-b', email: 'companion@example.test', nickname: '파도친구', role: 'member' },
  { id: 'demo-admin', email: 'admin@example.test', nickname: '운영자', role: 'admin' },
] as const
export const demoPassword = 'JejuOn-demo-2026!'

export class Store {
  readonly db: DatabaseSync
  constructor(path = process.env.DEMO_DB || '.runtime/demo.sqlite') {
    if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL')
    const schemaVersion = () => Number(this.one('PRAGMA user_version')?.user_version)
    if (schemaVersion() < 2) this.tx(() => {
      const version = schemaVersion()
      if (version < 1) this.db.exec(readFileSync(new URL('../../db/001.sql', import.meta.url), 'utf8'))
      if (version < 2) {
        this.db.exec(readFileSync(new URL('../../db/002.sql', import.meta.url), 'utf8'))
        this.db.exec('PRAGMA user_version=2')
      }
    })
  }
  one(sql: string, ...params: SQLInputValue[]) { return this.db.prepare(sql).get(...params) as Row | undefined }
  all(sql: string, ...params: SQLInputValue[]) { return this.db.prepare(sql).all(...params) as Row[] }
  run(sql: string, ...params: SQLInputValue[]) { return this.db.prepare(sql).run(...params) }
  tx<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  me(row: Row): SessionUser {
    return { id: String(row.id), nickname: String(row.nickname), locale: row.locale as SessionUser['locale'],
      role: row.role as SessionUser['role'], fixture: Boolean(row.fixture) }
  }
  places(visible = true) {
    return this.all('SELECT document FROM places' + (visible ? " WHERE json_extract(document,'$.hidden')=0" : '')).map(row => parse<Place>(row.document))
  }
  upsertPlace(place: Place) {
    const search = searchTerm([...nameTerms(place), ...place.tags, place.region, place.category, place.address ?? ''].join(' '))
    this.run('INSERT INTO places VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET region=excluded.region,search=excluded.search,document=excluded.document',
      place.id, place.region, search, json(place))
  }
  upsertStat(stat: TourismStat) {
    this.run('INSERT INTO stats VALUES(?,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document', stat.id, json(stat))
  }
  trip(id: string, owner: string) {
    const row = this.one('SELECT document FROM trips WHERE id=? AND owner=?', id, owner)
    return row && readTripDocument(row.document)
  }
  putTrip(trip: Trip, owner: string, existing?: Trip) {
    const next = { ...trip, revision: (existing?.revision ?? 0) + 1, updated: stamp() }
    if (!existing) this.run('INSERT INTO trips VALUES(?,?,?,?)', next.id, owner, next.revision, json(next))
    else {
      this.run('INSERT INTO revisions VALUES(?,?,?)', existing.id, existing.revision, json(existing))
      this.run('UPDATE trips SET revision=?,document=? WHERE id=? AND owner=?', next.revision, json(next), next.id, owner)
    }
    return next
  }
  event(key: string, type: string, ref: string, data: object = {}) {
    this.run('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?)', key, type, ref, json(data), stamp())
  }
  post(row: Row, user?: string): Post {
    const id = String(row.id)
    const stats = this.one('SELECT count(*) AS n, avg(json_extract(document,\'$.satisfaction\')) AS value FROM reviews WHERE post=? AND author<>?', id, row.author)
    const count = (table: 'likes' | 'saves' | 'imports') => Number(this.one('SELECT count(*) AS n FROM ' + table + ' WHERE post=?', id)?.n)
    return {
      id, authorId: String(row.author), nickname: String(row.nickname), title: String(row.title), description: String(row.description),
      tags: parse(row.tags), travelled: Boolean(row.travelled), fixture: Boolean(row.fixture), created: String(row.created),
      snapshot: parse<Snapshot>(row.snapshot), rating: stats?.value == null ? null : Number(stats.value),
      reviewCount: Number(stats?.n ?? 0), likes: count('likes'), saves: count('saves'), imports: count('imports'),
      liked: Boolean(user && this.one('SELECT 1 FROM likes WHERE post=? AND user_id=?', id, user)),
      saved: Boolean(user && this.one('SELECT 1 FROM saves WHERE post=? AND user_id=?', id, user)),
    }
  }
  posts(user?: string) {
    return this.all('SELECT p.*,u.nickname FROM posts p JOIN users u ON p.author=u.id WHERE p.hidden=0 ORDER BY p.created DESC').map(row => this.post(row, user))
  }
  reviews(id: string): Review[] {
    return this.all('SELECT r.*,u.nickname FROM reviews r JOIN users u ON r.author=u.id WHERE post=? ORDER BY r.created DESC', id)
      .map(row => ({ ...parse<Review>(row.document), authorId: String(row.author), nickname: String(row.nickname),
        fixture: Boolean(row.fixture), created: String(row.created) }))
  }
  comments(id: string): Comment[] {
    return this.all('SELECT c.*,u.nickname FROM comments c JOIN users u ON c.author=u.id WHERE post=? ORDER BY c.created', id)
      .map(row => ({ id: String(row.id), authorId: String(row.author), body: String(row.body), nickname: String(row.nickname),
        fixture: Boolean(row.fixture), created: String(row.created) }))
  }
  quality(prefs: ReturnType<typeof defaultPrefs>): Quality {
    const groups = new Map<string, Map<string, number>>()
    const verified = prefs.catalog === 'verified'
    for (const row of this.all("SELECT p.snapshot,r.document,r.author,r.fixture FROM reviews r JOIN posts p ON p.id=r.post WHERE p.hidden=0 AND r.author<>p.author ORDER BY r.created")) {
      const route = parse<Snapshot>(row.snapshot)
      if (route.mode !== prefs.mode || route.party !== prefs.party || (prefs.region && !route.regions.includes(prefs.region))) continue
      const rating = parse<Review>(row.document)
      if (verified && (row.fixture || !rating.travelled)) continue
      if (!Number.isInteger(rating.satisfaction) || rating.satisfaction < 1 || rating.satisfaction > 5) continue
      for (const id of new Set(route.days.flatMap(day => day.map(item => item.place)))) {
        if (!id) continue
        const stats = groups.get(id) ?? new Map<string, number>()
        stats.set(String(row.author), rating.satisfaction)
        groups.set(id, stats)
      }
    }
    return Object.fromEntries([...groups].filter(([, value]) => value.size >= 5)
      .map(([id, values]) => [id, { value: adjustedRating([...values.values()].reduce((a, b) => a + b, 0), values.size) / 5, n: values.size }]))
  }
  audit(user: string, action: string, target: string) {
    this.run('INSERT INTO audit VALUES(?,?,?,?,?)', crypto.randomUUID(), user, action, target, stamp())
  }
  seed() {
    this.tx(() => {
      const existing = this.one("SELECT document FROM sources WHERE id='fixture-seed'")
      if (existing) {
        const installed = parse<{ version: number }>(existing.document).version
        if (installed < 2) {
          for (const place of fixturePlaces.filter(place => place.seasonSource)) {
            const row = this.one('SELECT document FROM places WHERE id=?', place.id)
            if (!row) continue
            const actual = parse<Place>(row.document)
            this.upsertPlace({ ...actual, season: place.season, seasonSource: place.seasonSource, source: place.source })
          }
        }
        if (installed < 3) {
          seedAnalytics(this, fixturePlaces)
          this.run("UPDATE sources SET document=? WHERE id='fixture-seed'", json({ version: 3, updated: stamp() }))
        }
        return
      }
      for (const place of fixturePlaces) this.upsertPlace(place)
      const hash = password(demoPassword)
      for (const user of demoProfiles) this.run("INSERT OR IGNORE INTO users VALUES(?,?,?,?,?,'ko',1)", user.id, user.email, hash, user.nickname, user.role)
      const names = ['바람 따라 걷는 제주 동쪽', '협재에서 애월까지, 푸른 서쪽', '폭포와 골목 사이 서귀포', '제주 북쪽의 느린 하루', '동쪽의 실내 여행', '서쪽 박물관 산책', '서귀포 가족 여행', '한라산 아래 주말']
      const regions = ['east', 'west', 'south', 'north'] as const
      const places = byPlace(fixturePlaces)
      names.forEach((title, i) => {
        const prefs = defaultPrefs()
        prefs.region = regions[i % 4]
        prefs.party = i % 3 === 0 ? 'couple' : i % 3 === 1 ? 'family' : 'friends'
        prefs.mode = i < 4 ? 'car' : (i % 2 ? 'walk' : 'transit')
        prefs.interests = i < 4 ? ['nature'] : ['indoor', 'culture']
        prefs.end = addDays(prefs.start, i % 3)
        const data = snapshot(generate(prefs, fixturePlaces).trip, places)
        const date = new Date(Date.now() - (i + 1) * 86400000).toISOString()
        const id = 'route-' + (i + 1)
        this.run('INSERT INTO posts (id,author,title,description,tags,travelled,snapshot,fixture,created) VALUES(?,?,?,?,?,?,?,?,?)',
          id, 'demo-a', title, '제주 여행 동선과 후기 기능을 둘러보는 시연용 일정입니다.', json(prefs.interests), 1, json({ ...data, title }), 1, date)
        if (i < 3) {
          const review = ratingSchema.parse({ satisfaction: 5 - (i % 2), convenience: 4, driving: 2, pace: 4, value: 4,
            minutes: 260 + i * 15, party: prefs.party, text: '동선이 여유로워 중간에 휴식 시간을 갖기 좋았어요. (시연용 후기)', travelled: true })
          this.run('INSERT INTO reviews VALUES(?,?,?,?,?)', id, 'demo-b', json(review), 1, date)
          this.run('INSERT INTO likes VALUES(?,?)', id, 'demo-b')
          this.run('INSERT INTO comments VALUES(?,?,?,?,?,?)', 'comment-' + id, id, 'demo-b', '다음 제주 여행에 참고할게요! (시연용)', date, 1)
        }
      })
      seedAnalytics(this, fixturePlaces)
      this.run('INSERT INTO sources VALUES(?,?)', 'fixture-seed', json({ version: 3, updated: stamp() }))
    })
  }
}

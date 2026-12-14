import { tourApiFeeLookup, tourApiFeeSource } from './tourapi-fees'
import { visitJejuContentId } from '../domain/visit-jeju'
import { visitJejuLocale, visitJejuLookup } from './visit-jeju'
import { anchorPlace, privateAnchorIds, privateReferences, privateScopes, resolvedAnchor, transportAnchor, isTravelAnchor } from '../domain/anchors'
import { anchorProvider, anchorSearchInput } from './anchor-search'
import { readArrivals } from './arrivals'
import { nameTerms, searchTerm } from '../domain/catalog'
import type { AppConfig } from './config'
import { kmaForecast, weatherRisk, type ForecastLookup } from './forecast'
import { weatherPlan } from './weather-plan'
import { verifiedSignals } from './public-data'
import express, { type Request, type Response, type NextFunction } from 'express'
import { z } from 'zod'
import { anchorReferenceSchema, anchorScopes, defaultPrefs, idSchema, locales, modes, parties, placeSchema, preferencesSchema, ratingSchema, regions, replanSchema, themes, tripSchema,
  type Place, type Replan, type RoadLeg, type SessionUser, type Snapshot, type Trip } from '../domain/model'
import { adjustedRating, byPlace, constraints, copySnapshot, generate, haversine, replan, reviseGeneratedTrip, score, algorithm, snapshot, totals } from '../domain/planning'
import { analytics, filters } from './analytics'
import { cachedProvider, connections, demoDirections, kakaoDirections, kmaObservations, routeSource, unavailable, weatherSource } from './providers'
import { digest, json, matches, parse, password, readTripDocument, stamp, Store, token } from './store'

class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}
const fail = (status: number, code: string): never => { throw new ApiError(status, code) }
const notFound = () => fail(404, 'notFound')
const authenticated = (res: Response): SessionUser => res.locals.user ?? fail(401, 'authRequired')
function administrator(res: Response) {
  const user = authenticated(res)
  if (user.role !== 'admin') fail(403, 'forbidden')
  return user
}
const pathId = (req: Request, key = 'id') => idSchema.parse(req.params[key])
const queryString = (req: Request, key: string, max = 100) => z.string().max(max).parse(req.query[key] ?? '')
const pagination = (req: Request) => z.coerce.number().int().min(1).max(10000).parse(req.query.page ?? '1')
const email = z.email().max(150).transform(value => value.toLowerCase())
const nickname = z.string().trim().min(2).max(26)
const credentials = z.object({ email, password: z.string().min(8).max(128) })
const signupFields = credentials.extend({ nickname, locale: z.enum(locales) })
const postFields = z.object({ title: z.string().trim().min(1).max(100), description: z.string().trim().min(1).max(500),
  tags: z.array(z.enum(themes)).max(5), travelled: z.boolean() })
const publishFields = postFields.extend({ trip: idSchema, selected: z.array(z.number().int().min(0).max(13)).min(1).max(14), key: idSchema })
const reportReasons = ['privacy', 'spam', 'abuse', 'falseInfo', 'other'] as const
const setState = z.object({ enabled: z.boolean() })
const oneDay = 86400000
const fallbackPassword = password(token())
const perPage = 12

function routeHandler(handler: (req: Request, res: Response) => unknown) {
  return async (req: Request, res: Response) => {
    const result = await handler(req, res)
    if (!res.headersSent) res.json({ data: result, mode: res.locals.runtimeMode ?? 'demo' })
  }
}

export function buildApi(store: Store, origin = process.env.APP_ORIGIN, config: AppConfig = { production: false, trustProxy: 0 }, forecastProvider?: ForecastLookup) {
  const api = express.Router()
  const tourApiKey = process.env.TOUR_API_KEY?.trim()
  const tourApiFee = tourApiKey ? tourApiFeeLookup(tourApiKey) : null
  const visitJejuKey = process.env.VISIT_JEJU_API_KEY?.trim()
  const visitJeju = visitJejuKey ? visitJejuLookup(visitJejuKey) : null
  const weatherKey = process.env.KMA_SERVICE_KEY
  const directionsKey = process.env.KAKAO_MOBILITY_REST_API_KEY
  const weather = weatherKey ? cachedProvider(kmaObservations(weatherKey), 15 * 60 * 1000) : null
  const directions = directionsKey ? kakaoDirections(directionsKey) : null
  const localSearch = anchorProvider(process.env.KAKAO_LOCAL_REST_API_KEY?.trim(), !config.production && process.env.DEMO_ANCHOR_SEARCH === '1')
  const forecasts = forecastProvider ?? (weatherKey?.trim() ? kmaForecast(weatherKey.trim()) : null)
  const availablePlaces = (visible = true) => store.places(visible).filter(place => !config.production || place.state === 'verified')
  const prefsFor = (prefs: ReturnType<typeof defaultPrefs>) => ({ ...prefs, age: '' as const,
    catalog: config.production ? 'verified' as const : prefs.catalog ?? 'demo' as const })
  const summary = (origin: ReturnType<typeof prefsFor>) => availablePlaces().filter(place => place.state === origin.catalog)
  const limits = new Map<string, { until: number; n: number }>()
  function limit(key: string, max: number, window = 60000, increments = 1) {
    const now = Date.now()
    if (limits.size > 9000) for (const [key, state] of limits) if (state.until < now) limits.delete(key)
    if (limits.size > 12000 && !limits.has(key)) fail(429, 'rateLimit')
    const state = limits.get(key)
    const entry = state && state.until > now ? state : { until: now + window, n: 0 }
    entry.n += increments
    limits.set(key, entry)
    if (entry.n > max) fail(429, 'rateLimit')
  }
  async function resolveAnchorPlaces(prefs: ReturnType<typeof defaultPrefs>, ip: string) {
    const refs = privateReferences(prefs)
    const scopes = privateScopes.filter(scope => refs[scope])
    if (!scopes.length) return []
    limit('anchor:' + ip, 40, 60000, scopes.length)
    const places = await Promise.all(scopes.map(async scope => {
      const reference = refs[scope]
      const hit = reference && await localSearch.resolve(reference, scope)
      return hit ? resolvedAnchor(privateAnchorIds[scope], hit) : null
    }))
    return places.flatMap(place => place ?? [])
  }
  const post = (id: string) => store.one('SELECT p.*,u.nickname FROM posts p JOIN users u ON u.id=p.author WHERE p.id=? AND p.hidden=0 AND (?=0 OR (p.fixture=0 AND u.fixture=0))', id, Number(config.production)) ?? notFound()
  const owned = (id: string, user: SessionUser) => store.trip(id, user.id) ?? notFound()
  const antiPrivate = (value: string) => {
    if (/(?:\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|(?:010|011|016)[ -]?\d{3,4}[ -]?\d{4}|\b\d{6}-[1-4]\d{6}\b)/i.test(value)) fail(400, 'privateText')
  }
  const cleanPost = (data: z.infer<typeof postFields>) => {
    antiPrivate(data.title)
    antiPrivate(data.description)
    return data
  }
  const safeData = (trip: Trip, places: Place[]) => ({
    party: trip.prefs.party, mode: trip.prefs.mode, days: trip.days.length, interests: trip.prefs.interests,
    regions: trip.days.flatMap(day => day.items.flatMap(item => {
      const place = places.find(place => place.id === item.place)
      return place && !isTravelAnchor(place.id) ? [place.region] : []
    })), ...totals({
      ...trip,
      days: trip.days.map(day => ({ ...day, items: day.items.filter(item => !item.place || !isTravelAnchor(item.place)) })),
      prefs: { ...trip.prefs, lodging: undefined, returnPoint: undefined, departurePoint: undefined, pickupPoint: undefined, checkInAt: undefined },
    }, byPlace(places.filter(place => !isTravelAnchor(place.id)))),
  })
  function verifyLocations(trip: Trip) {
    const ids = new Set(availablePlaces(false).map(place => place.id))
    const p = trip.prefs
    const items = trip.days.flatMap(day => day.items.flatMap(item => {
      if (item.place === privateAnchorIds.pickup && p.pickupPoint) return []
      if (item.place === privateAnchorIds.lodging && p.lodging) return []
      return item.place ? [item.place] : []
    }))
    if ([...items, p.stay, ...p.required, ...p.visited, ...p.exclude].some(id => id && !ids.has(id))
      || [p.from, p.to].some(id => id && !ids.has(id) && !transportAnchor(id))) fail(400, 'invalid')
  }
  function recordTrip(trip: Trip) {
    if (!trip.prefs.consent) return
    store.event('trip:' + trip.id, 'trip', trip.id, safeData(trip, store.places()))
    if (trip.run && store.one("SELECT 1 FROM events WHERE type='generate' AND ref=?", trip.run)) {
      store.event('saved:' + trip.run, 'planSaved', trip.run)
    }
  }
  function signIn(res: Response, row: Parameters<Store['me']>[0], req: Request) {
    const secret = token()
    if (res.locals.sessionHash) store.run('DELETE FROM sessions WHERE hash=?', res.locals.sessionHash)
    store.run('DELETE FROM sessions WHERE expires<?', Date.now())
    store.run('INSERT INTO sessions VALUES(?,?,?)', digest(secret), row.id, Date.now() + oneDay * 3)
    res.cookie('jeju', secret, { httpOnly: true, secure: req.secure || Boolean(origin?.startsWith('https:')), sameSite: 'lax',
      maxAge: oneDay * 3, path: '/' })
    return store.me(row)
  }

  api.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': origin ? 'same-site' : 'same-origin' })
    res.locals.runtimeMode = config.production ? 'production' : 'demo'
    const caller = req.get('origin')
    const same = caller && (caller === origin || (!config.production && req.get('sec-fetch-site') === 'same-origin'
      && (() => { try { return new URL(caller).host === req.get('host') || new URL(caller).host === req.get('x-forwarded-host') } catch { return false } })()))
    if (caller && caller === origin) res.set({
      'Access-Control-Allow-Origin': caller, 'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type, X-Jeju-Request',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS', Vary: 'Origin',
    })
    if (req.method === 'OPTIONS') { res.sendStatus(same ? 204 : 403); return }
    if (!['GET', 'HEAD'].includes(req.method) && (req.get('x-jeju-request') !== '1' || (caller && !same))) {
      next(new ApiError(403, 'forbidden'))
      return
    }
    const cookie = /(?:^|;\s*)jeju=([\w-]{43})(?:;|$)/.exec(req.get('cookie') ?? '')?.[1]
    if (cookie) {
      res.locals.sessionHash = digest(cookie)
      const user = store.one('SELECT u.* FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.hash=? AND s.expires>?',
        res.locals.sessionHash, Date.now())
      if (user && (!config.production || !user.fixture)) res.locals.user = store.me(user)
    }
    limit('global:' + (req.ip ?? 'local'), 600)
    next()
  })
  api.use(express.json({ limit: '192kb' }))
  const revision = process.env.RAILWAY_GIT_COMMIT_SHA
  const release = revision && /^[0-9a-f]{40}$/i.test(revision) ? { revision, startedAt: stamp() } : undefined
  api.get('/health', routeHandler(() => ({ ready: true, connections, release })))
  api.get('/runtime', routeHandler(() => ({ production: config.production,
    mapKey: config.mapKey ?? null, odsay: config.odsay ?? null, directions: Boolean(directions), forecasts: Boolean(forecasts), anchorSearch: localSearch.source, visitJeju: Boolean(visitJeju), tourApiFees: Boolean(tourApiFee) })))
  api.post('/anchors/search', routeHandler(async (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    limit('anchor:' + (req.ip ?? 'local'), 40)
    const result = await localSearch.search(anchorSearchInput.parse(req.body))
    return result ?? fail(503, 'anchorSearchUnavailable')
  }))
  api.post('/anchors/resolve', routeHandler(async (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    limit('anchor:' + (req.ip ?? 'local'), 40)
    const input = z.object({ reference: anchorReferenceSchema, scope: z.enum(anchorScopes) }).parse(req.body)
    return await localSearch.resolve(input.reference, input.scope) ?? null
  }))
  api.get('/session', routeHandler((_req, res) => res.locals.user ?? null))
  api.post('/auth/login', routeHandler((req, res) => {
    const data = credentials.parse(req.body)
    limit('login:' + (req.ip ?? 'local'), 12)
    const user = store.one('SELECT * FROM users WHERE email=?', data.email)
    const ok = matches(data.password, String(user?.password ?? fallbackPassword))
    if (!ok || !user || (config.production && user.fixture)) return fail(401, 'loginError')
    return signIn(res, user, req)
  }))
  api.post('/auth/signup', routeHandler((req, res) => {
    limit('signup:' + (req.ip ?? 'local'), 10)
    const data = signupFields.parse(req.body)
    if (config.production) {
      if (data.email.endsWith('.test') || data.password.length < 12) return fail(400, 'invalid')
    } else if (!data.email.endsWith('.test')) fail(400, 'demoEmail')
    antiPrivate(data.nickname)
    const id = crypto.randomUUID()
    const result = store.run("INSERT OR IGNORE INTO users VALUES(?,?,?,?,'member',?,0)", id, data.email, password(data.password), data.nickname, data.locale)
    if (!result.changes) fail(400, 'signupError')
    return signIn(res, store.one('SELECT * FROM users WHERE id=?', id)!, req)
  }))
  api.post('/auth/logout', routeHandler((_req, res) => {
    if (res.locals.sessionHash) store.run('DELETE FROM sessions WHERE hash=?', res.locals.sessionHash)
    res.clearCookie('jeju', { path: '/' })
    return null
  }))
  api.patch('/account', routeHandler((req, res) => {
    const user = authenticated(res)
    const data = z.object({ nickname, locale: z.enum(locales) }).parse(req.body)
    antiPrivate(data.nickname)
    store.run('UPDATE users SET nickname=?,locale=? WHERE id=?', data.nickname, data.locale, user.id)
    return { ...user, ...data }
  }))
  api.delete('/account', routeHandler((_req, res) => {
    const user = authenticated(res)
    if (user.fixture) fail(400, 'fixtureAccount')
    store.run('DELETE FROM users WHERE id=?', user.id)
    res.clearCookie('jeju', { path: '/' })
    return null
  }))

  api.get('/places', routeHandler(req => {
    const search = searchTerm(queryString(req, 'q'))
    const region = z.enum(['', ...regions]).parse(req.query.region ?? '')
    const tag = z.enum(['', ...themes]).parse(req.query.tag ?? '')
    const setting = z.enum(['', 'indoor', 'outdoor', 'mixed']).parse(req.query.setting ?? '')
    const sort = z.enum(['relevant', 'name', 'distance']).parse(req.query.sort ?? 'relevant')
    const locale = z.enum(locales).parse(req.query.locale ?? 'ko')
    const needs = z.enum(['', 'parking', 'accessible', 'charging', 'free', 'paid']).parse(req.query.needs ?? '')
    const season = z.enum(['', 'spring', 'summer', 'autumn', 'winter']).parse(req.query.season ?? '')
    const position = req.query.lat === undefined ? null : z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).parse(req.query)
    const area = req.query.area === undefined ? null : z.tuple([z.number(), z.number(), z.number(), z.number()])
      .parse(String(req.query.area).split(',').map(Number))
    const catalog = z.enum(['demo', 'verified']).parse(req.query.catalog ?? (config.production ? 'verified' : 'demo'))
    const where = "WHERE json_extract(document,'$.hidden')=0 AND json_extract(document,'$.state')=?"
    const state = config.production ? 'verified' : catalog
    const all = store.all('SELECT document FROM places ' + where + ' AND (?=\'\' OR region=?) AND instr(search,?)>0',
      state, region, region, search).map(row => parse<Place>(row.document))
    const found = all.filter(place => (!tag || place.tags.includes(tag)) && (!setting || setting === place.setting)
      && (!season || place.season === season)
      && (!area || (place.lng >= area[0] && place.lat >= area[1] && place.lng <= area[2] && place.lat <= area[3]))
      && (!needs || (needs === 'free' ? place.price === 0 : needs === 'paid' ? (place.price ?? 0) > 0 : place[needs] === true)))
    if (sort === 'name') found.sort((a, b) => (a.names[locale] || a.names.ko).localeCompare(b.names[locale] || b.names.ko, locale))
    if (sort === 'distance' && position) found.sort((a, b) => haversine(position, a) - haversine(position, b))
    if (sort === 'relevant' && search) found.sort((a, b) =>
      Number(nameTerms(b).some(name => searchTerm(name).startsWith(search))) - Number(nameTerms(a).some(name => searchTerm(name).startsWith(search))))
    const page = pagination(req)
    return { items: found.slice((page - 1) * perPage, page * perPage), total: found.length, perPage }
  }))
  api.get('/places/catalog', routeHandler(() => availablePlaces()))
  api.get('/places/:id/tourapi-fee', routeHandler(async req => {
    const id = pathId(req)
    const place = availablePlaces().find(item => item.id === id)
    if (!tourApiFee || !place || place.hidden || place.state !== 'verified') return notFound()
    limit('tourapi-fee:' + (req.ip ?? 'local'), 5)
    limit('tourapi-fee:minute', 12)
    limit('tourapi-fee:day', 120, oneDay)
    try {
      const result = await tourApiFee(place)
      return { state: result.state, current: result.current, candidate: result.candidate, checked: stamp(), source: tourApiFeeSource }
    } catch {
      return fail(503, 'tourApiFeeUnavailable')
    }
  }))
  api.get('/places/:id/visit-jeju', routeHandler(async req => {
    const id = pathId(req)
    const place = availablePlaces().find(item => item.id === id)
    const contentId = place && visitJejuContentId(place)
    if (!visitJeju || !contentId) return notFound()
    const locale = z.enum(locales).parse(req.query.locale ?? 'ko')
    limit('visit-jeju:' + (req.ip ?? 'local'), 10)
    limit('visit-jeju:global', 25)
    return visitJeju(contentId, visitJejuLocale(locale))
  }))
  api.get('/places/:id', routeHandler(req => availablePlaces().find(place => place.id === pathId(req)) ?? notFound()))
  api.get('/tourism/arrivals', routeHandler(() => readArrivals(store)))
  api.get('/weather', routeHandler(() => unavailable(weatherSource)))
  api.post('/routes/estimate', routeHandler(req => {
    const data = z.object({ from: idSchema, to: idSchema, mode: z.enum(modes) }).parse(req.body)
    const map = byPlace(store.places())
    const from = map.get(data.from) ?? notFound()
    const to = map.get(data.to) ?? notFound()
    return demoDirections({ from, to, mode: data.mode })
  }))
  api.post('/routes/day', routeHandler(async (req, res) => {
    const user = authenticated(res)
    limit('road:' + user.id, 8)
    const body = z.object({ stops: z.array(idSchema).min(2).max(12) }).parse(req.body)
    const placeMap = byPlace(availablePlaces())
    const stops = body.stops.map(id => anchorPlace(placeMap, id) ?? notFound())
    if (!directions || stops.some(place => place.state !== 'verified')) return []
    const pairs = stops.slice(1).map((to, index) => ({ from: stops[index], to }))
    const unique = [...new Map(pairs.map(pair => [pair.from.id + ':' + pair.to.id, pair])).values()]
    limit('road-provider', 24, 60000, unique.length)
    const segments: RoadLeg[] = []
    for (let index = 0; index < unique.length; index += 4) {
      const block = await Promise.all(unique.slice(index, index + 4).map(async pair => {
        const result = pair.from.id === pair.to.id || pair.from.island || pair.to.island
          ? unavailable<{ km: number; minutes: number; points?: [number, number][] }>(routeSource)
          : await directions({ ...pair, mode: 'car' })
        return { from: pair.from.id, to: pair.to.id, km: result.data?.km ?? null, minutes: result.data?.minutes ?? null,
          points: result.data?.points, state: result.state, source: result.source, at: result.at }
      }))
      segments.push(...block)
    }
    return segments
  }))
  api.post('/plans/generate', routeHandler(async req => {
    limit('plan:' + (req.ip ?? 'local'), 45)
    const input = z.object({ prefs: preferencesSchema, title: z.string().trim().min(1).max(100), key: idSchema,
      previous: tripSchema.optional(),
    }).parse(req.body)
    const prefs = prefsFor(input.prefs)
    if (input.previous && (input.previous.origin !== 'ai' || input.previous.prefs.start !== prefs.start
      || input.previous.prefs.end !== prefs.end)) fail(400, 'invalid')
    const places = summary(prefs)
    const ids = new Set(places.map(place => place.id))
    if ([prefs.stay, ...prefs.required].some(id => id && !ids.has(id))
      || [prefs.from, prefs.to].some(id => id && !ids.has(id) && !transportAnchor(id))) fail(400, 'catalogMismatch')
    const anchors = await resolveAnchorPlaces(prefs, req.ip ?? 'local')
    if (Object.values(privateReferences(prefs)).filter(Boolean).length !== anchors.length) fail(422, 'anchorResolveFailed')
    places.push(...anchors)
    const output = generate(prefs, places, store.quality(prefs), input.title, verifiedSignals(store, places))
    if (input.previous) {
      output.trip = reviseGeneratedTrip(input.previous, output.trip, byPlace(places))
      const scheduled = new Set(output.trip.days.flatMap(day => day.items)
        .filter(item => item.visit !== 'skipped').map(item => item.place))
      if (prefs.checkInAt && !output.trip.days[0].items.some(item => item.place === privateAnchorIds.lodging))
        fail(422, 'checkInDayFull')
      output.warnings = output.warnings.filter(({ key, place }) => key !== 'noPlan'
        && !(place && scheduled.has(place) && ['requiredConflict', 'arrivalRequiredConflict', 'seasonUnavailable'].includes(key)))
      if (![...scheduled].some(id => id && !isTravelAnchor(id))) output.warnings.push({ key: 'noPlan' })
    }
    if (forecasts) output.trip = await weatherPlan(output.trip, places, forecasts)
    output.trip.run = input.key
    if (prefs.consent) store.event('generation:' + input.key, 'generate', input.key, safeData(output.trip, places))
    return { ...output, warnings: [...output.warnings, ...constraints(output.trip, byPlace(places))] }
  }))

  api.get('/trips', routeHandler((_req, res) => store.all('SELECT document FROM trips WHERE owner=? ORDER BY json_extract(document,\'$.updated\') DESC',
    authenticated(res).id).map(row => readTripDocument(row.document))))
  api.get('/trips/:id', routeHandler((req, res) => owned(pathId(req), authenticated(res))))
  api.post('/trips', routeHandler((req, res) => {
    const owner = authenticated(res)
    const trip = tripSchema.parse(req.body)
    verifyLocations(trip)
    return store.tx(() => {
      const previous = store.trip(trip.id, owner.id)
      if (previous) return previous
      if (store.one('SELECT 1 FROM trips WHERE id=?', trip.id)) return fail(409, 'conflict')
      const saved = store.putTrip({ ...trip, prefs: { ...trip.prefs, age: '' }, sourcePost: null }, owner.id)
      recordTrip(saved)
      return saved
    })
  }))
  api.patch('/trips/:id', routeHandler((req, res) => {
    const user = authenticated(res)
    const trip = tripSchema.parse(req.body)
    verifyLocations(trip)
    return store.tx(() => {
      const old = owned(pathId(req), user)
      if (trip.id !== old.id || old.revision !== trip.revision) return fail(409, 'conflict')
      return store.putTrip({ ...trip, prefs: { ...trip.prefs, age: '' }, origin: old.origin, sourcePost: old.sourcePost, run: old.run }, user.id, old)
    })
  }))
  api.delete('/trips/:id', routeHandler((req, res) => {
    const user = authenticated(res)
    const revision = z.number().int().positive().parse(req.body?.revision)
    const result = store.run('DELETE FROM trips WHERE id=? AND owner=? AND revision=?', pathId(req), user.id, revision)
    if (!result.changes) {
      owned(pathId(req), user)
      fail(409, 'conflict')
    }
    return null
  }))
  api.get('/trips/:id/revisions', routeHandler((req, res) => {
    const trip = owned(pathId(req), authenticated(res))
    return store.all('SELECT version,document FROM revisions WHERE trip=? ORDER BY version DESC LIMIT 20', trip.id).map(row => ({
      version: Number(row.version), updated: parse<Trip>(row.document).updated,
    }))
  }))
  api.post('/trips/:id/restore', routeHandler((req, res) => {
    const user = authenticated(res)
    const data = z.object({ version: z.number().int().positive(), revision: z.number().int().positive() }).parse(req.body)
    return store.tx(() => {
      const trip = owned(pathId(req), user)
      if (trip.revision !== data.revision) return fail(409, 'conflict')
      const row = store.one('SELECT document FROM revisions WHERE trip=? AND version=?', trip.id, data.version) ?? notFound()
      return store.putTrip(readTripDocument(row.document), user.id, trip)
    })
  }))
  api.post('/trips/:id/replan', routeHandler(async (req, res) => {
    const user = authenticated(res)
    limit('replan:' + user.id, 40)
    const trip = owned(pathId(req), user)
    const input = replanSchema.parse(req.body)
    if (input.day >= trip.days.length) return fail(400, 'invalid')
    if ((input.trigger === 'closure' || input.trigger === 'crowd') && !trip.days[input.day].items.some(item => item.place && item.place === input.place)) {
      return fail(400, 'invalid')
    }
    const prefs = prefsFor(input.preferences ?? trip.prefs)
    if (input.preferences) input.preferences = prefs
    const places = availablePlaces()
    let weather
    let weatherPlace
    if (input.weatherMode === 'official') {
      if (input.trigger !== 'rain' || prefs.catalog !== 'verified' || input.preferences) return fail(400, 'weatherVerifiedOnly')
      if (!forecasts) return fail(503, 'weatherUnavailable')
      const day = trip.days[input.day]
      const location = day.items.find(item => item.visit === 'pending' && !item.locked && item.place
        && places.some(place => place.id === item.place && place.state === 'verified' && place.setting === 'outdoor'))
      const place = places.find(place => place.id === location?.place)
      if (!place || !location) return fail(422, 'weatherPlaceMissing')
      limit('weather-provider', 30)
      weather = await forecasts(place, day.date, location.time)
      if (!weather) return fail(503, 'weatherUnavailable')
      if (!weatherRisk(weather)) {
        if (weather.precipitation === null || weather.wind === null) return fail(503, 'weatherUnavailable')
        return fail(422, 'weatherNoRisk')
      }
      weatherPlace = place.id
    }
    places.push(...await resolveAnchorPlaces(prefs, req.ip ?? 'local'))
    const proposed: Replan = { id: crypto.randomUUID(),
      ...replan(trip, input, places, store.quality(prefs), verifiedSignals(store, places), weatherPlace),
      base: trip.revision, trigger: input.trigger, weather: weather ?? undefined }
    store.tx(() => {
      store.run('DELETE FROM proposals WHERE created<?', new Date(Date.now() - oneDay).toISOString())
      store.run('INSERT INTO proposals VALUES(?,?,?,?,?,?)', proposed.id, user.id, trip.id, trip.revision, json(proposed), stamp())
      if (trip.prefs.consent) store.event('replan:' + proposed.id, 'replan', proposed.id, safeData(trip, places))
    })
    return proposed
  }))
  api.post('/trips/:id/replan/apply', routeHandler((req, res) => {
    const owner = authenticated(res)
    const id = idSchema.parse(req.body?.proposal)
    return store.tx(() => {
      const trip = owned(pathId(req), owner)
      const row = store.one('SELECT * FROM proposals WHERE id=? AND owner=? AND trip=? AND created>=?', id, owner.id, trip.id,
        new Date(Date.now() - oneDay).toISOString()) ?? notFound()
      if (Number(row.base) !== trip.revision) return fail(409, 'conflict')
      const proposal = parse<Replan>(row.document)
      const next = store.putTrip(tripSchema.parse(proposal.trip), owner.id, trip)
      store.run('DELETE FROM proposals WHERE id=?', id)
      if (trip.prefs.consent) store.event('apply:' + id, 'apply', id)
      return next
    })
  }))
  api.post('/trips/:id/share', routeHandler((req, res) => {
    const trip = owned(pathId(req), authenticated(res))
    const expiry = Date.now() + 7 * oneDay
    const secret = token()
    const data = { ...snapshot(trip, byPlace(store.places())), title: 'JEJU:ON' }
    store.run('INSERT INTO links VALUES(?,?,?,?) ON CONFLICT(trip) DO UPDATE SET hash=excluded.hash,expires=excluded.expires,document=excluded.document',
      trip.id, digest(secret), expiry, json(data))
    return { token: secret, expires: new Date(expiry).toISOString() }
  }))
  api.delete('/trips/:id/share', routeHandler((req, res) => {
    const trip = owned(pathId(req), authenticated(res))
    store.run('DELETE FROM links WHERE trip=?', trip.id)
    return null
  }))
  const shared = (req: Request) => {
    limit('share:' + (req.ip ?? 'local'), 90)
    const key = z.string().regex(/^[\w-]{43}$/).parse(req.params.token)
    const row = store.one('SELECT document,expires FROM links WHERE hash=? AND expires>?', digest(key), Date.now()) ?? notFound()
    return { snapshot: parse<Snapshot>(row.document), expires: new Date(Number(row.expires)).toISOString() }
  }
  api.get('/share/:token', routeHandler(shared))
  api.post('/share/:token/import', routeHandler((req, res) => {
    const user = authenticated(res)
    const data = shared(req)
    const id = idSchema.parse(req.body?.key)
    return store.tx(() => {
      const old = store.trip(id, user.id)
      if (old) return old
      if (store.one('SELECT 1 FROM trips WHERE id=?', id)) return fail(409, 'conflict')
      const trip = copySnapshot(data.snapshot, defaultPrefs(), null)
      return store.putTrip({ ...trip, id }, user.id)
    })
  }))

  api.get('/favorites', routeHandler((_req, res) => store.all('SELECT place FROM favorites WHERE user_id=?', authenticated(res).id).map(row => String(row.place))))
  api.put('/favorites/:id', routeHandler((req, res) => {
    const user = authenticated(res)
    const id = pathId(req)
    const { enabled } = setState.parse(req.body)
    if (enabled) {
      if (!store.places().some(place => place.id === id)) notFound()
      store.run('INSERT OR IGNORE INTO favorites VALUES(?,?)', user.id, id)
    } else store.run('DELETE FROM favorites WHERE user_id=? AND place=?', user.id, id)
    return enabled
  }))

  api.get('/community', routeHandler((req, res) => {
    const q = queryString(req, 'q').trim().toLowerCase()
    const region = z.enum(['', ...regions]).parse(req.query.region ?? '')
    const party = z.enum(['', ...parties]).parse(req.query.party ?? '')
    const mode = z.enum(['', ...modes]).parse(req.query.mode ?? '')
    const tag = z.enum(['', ...themes]).parse(req.query.tag ?? '')
    const days = z.coerce.number().int().min(0).max(14).parse(req.query.days ?? 0)
    const sort = z.enum(['latest', 'popular', 'rating', 'saved']).parse(req.query.sort ?? 'latest')
    const list = store.posts(res.locals.user?.id).filter(p => (p.title + ' ' + p.description).toLowerCase().includes(q)
      && (!region || p.snapshot.regions.includes(region)) && (!party || p.snapshot.party === party)
      && (!mode || p.snapshot.mode === mode) && (!tag || p.tags.includes(tag)) && (!days || p.snapshot.days.length === days)
      && (sort !== 'saved' || p.saved))
    const strength = (p: typeof list[number]) => p.likes + 2 * p.saves + 3 * p.imports + p.reviewCount
    if (sort === 'popular') list.sort((a, b) => strength(b) - strength(a))
    if (sort === 'rating') list.sort((a, b) => (b.rating === null ? 0 : adjustedRating(b.rating * b.reviewCount, b.reviewCount))
      - (a.rating === null ? 0 : adjustedRating(a.rating * a.reviewCount, a.reviewCount)))
    const page = pagination(req)
    return { items: list.slice((page - 1) * perPage, page * perPage), total: list.length, perPage }
  }))
  api.get('/community/:id', routeHandler((req, res) => {
    const id = pathId(req)
    const found = store.post(post(id), res.locals.user?.id)
    const reported = res.locals.user && store.one('SELECT state FROM reports WHERE post=? AND reporter=?', id, res.locals.user.id)
    return { ...found, reviews: store.reviews(id), comments: store.comments(id), reportStatus: reported?.state ?? null }
  }))
  api.post('/community', routeHandler((req, res) => {
    const user = authenticated(res)
    limit('publish:' + user.id, 25)
    const data = publishFields.parse(req.body)
    cleanPost(data)
    return store.tx(() => {
      const prior = store.one('SELECT id FROM posts WHERE author=? AND request_key=?', user.id, data.key)
      if (prior) return { id: prior.id }
      const trip = owned(data.trip, user)
      const publicText = searchTerm(data.title + ' ' + data.description)
      if (Object.values(privateReferences(trip.prefs, true)).some(point => point?.method === 'address'
        && publicText.includes(searchTerm(point.query)))) return fail(400, 'privateText')
      const selected = [...new Set(data.selected)]
      if (selected.some(index => !trip.days[index]) || !selected.some(index => trip.days[index].items.some(item => item.place && !isTravelAnchor(item.place) && item.visit !== 'skipped'))) {
        return fail(400, 'noPlan')
      }
      const safe = { ...snapshot(trip, byPlace(store.places()), selected), title: data.title }
      const id = crypto.randomUUID()
      store.run('INSERT INTO posts (id,author,title,description,tags,travelled,snapshot,created,request_key) VALUES(?,?,?,?,?,?,?,?,?)',
        id, user.id, data.title, data.description, json(data.tags), Number(data.travelled), json(safe), stamp(), data.key)
      return { id }
    })
  }))
  api.patch('/community/:id', routeHandler((req, res) => {
    const user = authenticated(res)
    const id = pathId(req)
    const data = cleanPost(postFields.parse(req.body))
    const result = store.run("UPDATE posts SET title=?,description=?,tags=?,travelled=?,snapshot=json_set(snapshot,'$.title',?) WHERE id=? AND author=? AND hidden=0",
      data.title, data.description, json(data.tags), Number(data.travelled), data.title, id, user.id)
    if (!result.changes) notFound()
    return { id }
  }))
  api.delete('/community/:id', routeHandler((req, res) => {
    const result = store.run('DELETE FROM posts WHERE id=? AND author=?', pathId(req), authenticated(res).id)
    if (!result.changes) notFound()
    return null
  }))
  api.post('/community/:id/view', routeHandler(req => {
    limit('view:' + (req.ip ?? 'local'), 60)
    const id = pathId(req)
    const session = z.uuid().parse(req.body?.session)
    const data = parse<Snapshot>(post(id).snapshot)
    store.event('view:' + digest(session + ':' + id), 'postView', id, { party: data.party, regions: data.regions })
    return true
  }))
  api.post('/community/:id/import', routeHandler((req, res) => {
    const user = authenticated(res)
    const id = pathId(req)
    const { key, session } = z.object({ key: idSchema, session: z.uuid().nullish() }).parse(req.body)
    return store.tx(() => {
      const previous = store.one('SELECT trip FROM imports WHERE post=? AND user_id=? AND request_key=?', id, user.id, key)
      if (previous) return owned(String(previous.trip), user)
      const data = parse<Snapshot>(post(id).snapshot)
      const trip = store.putTrip(copySnapshot(data, defaultPrefs(), id), user.id)
      store.run('INSERT INTO imports VALUES(?,?,?,?)', id, user.id, key, trip.id)
      if (session) {
        const view = 'view:' + digest(session + ':' + id)
        if (store.one("SELECT 1 FROM events WHERE key=? AND type='postView'", view)) {
          store.event('import:' + view, 'postImport', id, { view, party: data.party, regions: data.regions })
        }
      }
      return trip
    })
  }))
  api.put('/community/:id/reviews', routeHandler((req, res) => {
    const user = authenticated(res)
    limit('review:' + user.id, 30)
    const id = pathId(req)
    const found = post(id)
    const data = ratingSchema.parse(req.body)
    antiPrivate(data.text)
    if (parse<Snapshot>(found.snapshot).mode !== 'car') data.driving = null
    store.run('INSERT INTO reviews VALUES(?,?,?,0,?) ON CONFLICT(post,author) DO UPDATE SET document=excluded.document,fixture=0',
      id, user.id, json(data), stamp())
    return true
  }))
  api.delete('/community/:id/reviews', routeHandler((req, res) => {
    store.run('DELETE FROM reviews WHERE post=? AND author=?', pathId(req), authenticated(res).id)
    return null
  }))
  for (const [link, table] of [['like', 'likes'], ['save', 'saves']] as const) {
    api.put('/community/:id/' + link, routeHandler((req, res) => {
      const user = authenticated(res)
      const id = pathId(req)
      post(id)
      const { enabled } = setState.parse(req.body)
      if (enabled) store.run('INSERT OR IGNORE INTO ' + table + ' VALUES(?,?)', id, user.id)
      else store.run('DELETE FROM ' + table + ' WHERE post=? AND user_id=?', id, user.id)
      return enabled
    }))
  }
  api.post('/community/:id/comments', routeHandler((req, res) => {
    const user = authenticated(res)
    limit('comment:' + user.id, 40)
    const id = pathId(req)
    post(id)
    const data = z.object({ id: idSchema, body: z.string().trim().min(1).max(1000) }).parse(req.body)
    antiPrivate(data.body)
    store.run('INSERT OR IGNORE INTO comments VALUES(?,?,?,?,?,0)', data.id, id, user.id, data.body, stamp())
    return { id: data.id }
  }))
  api.delete('/community/:id/comments/:comment', routeHandler((req, res) => {
    if (!store.run('DELETE FROM comments WHERE id=? AND post=? AND author=?', pathId(req, 'comment'), pathId(req), authenticated(res).id).changes) notFound()
    return null
  }))
  api.post('/reports', routeHandler((req, res) => {
    const user = authenticated(res)
    limit('report:' + user.id, 15)
    const data = z.object({ post: idSchema, reason: z.enum(reportReasons) }).parse(req.body)
    post(data.post)
    store.run('INSERT OR IGNORE INTO reports (id,reporter,post,reason,created) VALUES(?,?,?,?,?)',
      crypto.randomUUID(), user.id, data.post, data.reason, stamp())
    return true
  }))

  api.get('/admin/providers', routeHandler((_req, res) => {
    administrator(res)
    return { weather: Boolean(weather), directions: Boolean(directions) }
  }))
  api.post('/admin/providers/weather', routeHandler((req, res) => {
    const user = administrator(res)
    limit('provider:' + user.id, 8)
    const grid = z.object({ nx: z.number().int().min(40).max(80), ny: z.number().int().min(15).max(60) }).parse(req.body)
    return weather ? weather(grid) : unavailable(weatherSource)
  }))
  api.post('/admin/providers/car', routeHandler((req, res) => {
    const user = administrator(res)
    limit('provider:' + user.id, 8)
    const input = z.object({ from: idSchema, to: idSchema }).parse(req.body)
    if (!directions) return unavailable(routeSource)
    const catalog = byPlace(store.places().filter(place => place.state === 'verified'))
    return directions({ from: catalog.get(input.from) ?? notFound(), to: catalog.get(input.to) ?? notFound(), mode: 'car' })
  }))

  api.get('/admin/recommendation', routeHandler((req, res) => {
    administrator(res)
    const places = availablePlaces()
    const id = idSchema.parse(req.query.place)
    const place = places.find(item => item.id === id) ?? notFound()
    const input = z.object({ mode: z.enum(modes), party: z.enum(parties) }).parse(req.query)
    const prefs = prefsFor({ ...defaultPrefs(), ...input, region: place.region, catalog: place.state })
    const quality = store.quality(prefs)
    const official = verifiedSignals(store, places)
    const scored = score(place, prefs, undefined, quality, official)
    const prior = score(place, prefs, undefined, {}, official)
    const withoutOfficial = score(place, prefs, undefined, quality)
    return { algorithm, ...scored, reviewChange: scored.score - prior.score, officialChange: scored.score - withoutOfficial.score }
  }))
  api.get('/admin/analytics', routeHandler((req, res) => {
    administrator(res)
    return analytics(store, filters.parse(req.query))
  }))
  api.get('/admin/reports', routeHandler((_req, res) => {
    administrator(res)
    return store.all('SELECT r.id,r.post,r.reason,r.state,r.created,r.resolution,p.title,p.hidden FROM reports r JOIN posts p ON p.id=r.post ORDER BY r.created DESC LIMIT 200')
  }))
  api.patch('/admin/reports/:id', routeHandler((req, res) => {
    const user = administrator(res)
    const data = z.object({ action: z.enum(['hide', 'restore', 'dismiss']), reason: z.string().trim().min(1).max(240) }).parse(req.body)
    const id = pathId(req)
    return store.tx(() => {
      const row = store.one('SELECT * FROM reports WHERE id=?', id) ?? notFound()
      if (data.action !== 'dismiss') store.run('UPDATE posts SET hidden=? WHERE id=?', Number(data.action === 'hide'), row.post)
      store.run("UPDATE reports SET state='resolved',resolution=? WHERE id=?", data.reason, id)
      store.audit(user.id, data.action, String(row.post))
      return true
    })
  }))
  api.get('/admin/places', routeHandler((_req, res) => {
    administrator(res)
    return availablePlaces(false)
  }))
  api.put('/admin/places/:id', routeHandler((req, res) => {
    const user = administrator(res)
    const place = placeSchema.parse(req.body)
    if (pathId(req) !== place.id || (config.production ? place.state !== 'verified' || !place.rights : place.state !== 'demo'))
      fail(400, 'invalid')
    return store.tx(() => {
      store.upsertPlace(place)
      store.audit(user.id, place.hidden ? 'hidePlace' : 'editPlace', place.id)
      return place
    })
  }))
  api.get('/admin/sources', routeHandler((_req, res) => {
    administrator(res)
    return store.all("SELECT document FROM sources WHERE id<>'fixture-seed'").map(row => parse(row.document))
  }))
  api.put('/admin/sources/:id', routeHandler((req, res) => {
    const user = administrator(res)
    const id = pathId(req)
    if (id === 'fixture-seed') return fail(400, 'invalid')
    const data = z.object({ agency: z.string().trim().min(1).max(100), url: z.url({ protocol: /^https$/ }),
      license: z.string().trim().min(1).max(200), notes: z.string().max(300) }).parse(req.body)
    return store.tx(() => {
      store.run('INSERT INTO sources VALUES(?,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document',
        id, json({ ...data, id, updated: stamp() }))
      store.audit(user.id, 'editSource', id)
      return true
    })
  }))
  api.get('/admin/audit', routeHandler((_req, res) => {
    administrator(res)
    return store.all('SELECT id,action,target,created FROM audit ORDER BY created DESC LIMIT 100')
  }))

  api.use((_req, _res, next) => next(new ApiError(404, 'notFound')))
  api.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) { next(error); return }
    const requestId = crypto.randomUUID()
    const size = (error as { type?: string })?.type === 'entity.too.large'
    const syntax = (error as { type?: string })?.type === 'entity.parse.failed'
    const validation = error instanceof z.ZodError
    const status = error instanceof ApiError ? error.status : size ? 413 : validation || syntax ? 400 : 500
    const code = error instanceof ApiError ? error.code : size ? 'tooLong' : validation || syntax ? 'invalid' : 'serverError'
    if (status === 500) console.error(json({ requestId, status, code, category: error instanceof Error ? error.name : 'unknown' }))
    if (status === 429) res.set('Retry-After', '60')
    res.status(status).json({ error: { code, message: code, requestId } })
  })
  return api
}

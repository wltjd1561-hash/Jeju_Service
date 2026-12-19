import { anchorPlace, dayAnchors, dayDeadline, isTravelAnchor, privatePickupId, privateStayId, transportAnchors } from '../domain/anchors'
import { PrivateAnchorPicker, usePrivateAnchors } from './private-anchor'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, CalendarPlus, Check as CheckIcon, Cloud, CloudRain, Copy, Link2, Map as MapIcon, Plus, Route, Save, Send, Sparkles } from 'lucide-react'
import { Link, Navigate, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, useRemote, writeLocal } from '../app/api'
import { useApp } from '../app/state'
import { addDays, asMinutes, minutes, modes, preferencesSchema, replanSchema, triggers, tripSchema,
  type Day, type Item, type Place, type Preferences, type Replan, type ReplanInput, type RoadLeg, type Snapshot, type Trip, type Warning, type WeatherEvidence } from '../domain/model'
import { byPlace, constraints, cost, fitDayTimes, itemAt, route, summarizeLegs, totals } from '../domain/planning'
import { Alert, Arrow, Badge, Check, Confirm, Empty, Field, Load, LocalDate, Modal, Money, PageHead, PlaceCard, RemoteBlock, SearchBox, Select, Warnings, placeName } from '../ui/common'
import { anchorLabel, CostPanel, DayMap, DayTabs, PublicItinerary, Timeline, TravelNote, TripCard, TripSummary, useRoadRoute } from '../ui/itinerary'
import { useBusKey, type CheckedBusRoute } from '../ui/BusLeg'
import { CheckInField, PlacePicker, PreferencesFields } from './planner'
import { addToDraft, clearDraft, draftPath, draftWasRemoved, listDrafts, newManualDraft, saveDraft, savedDraft } from './trip-draft'

function ForecastSource({ evidence }: { evidence: WeatherEvidence }) {
  const { t, locale } = useApp()
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' })
  return <div className="muted">
    <a className="text-link" href={evidence.from} target="_blank" rel="noreferrer">{t('officialWeather')}</a>
    {evidence.issuedAt && <> · {t('forecastIssued')} <time dateTime={evidence.issuedAt}>{format.format(new Date(evidence.issuedAt))}</time> (KST)</>}
    {' · '}{t('forecastValid')} <time dateTime={evidence.validAt}>{format.format(new Date(evidence.validAt))}</time> (KST)
  </div>
}

function ForecastReading({ evidence }: { evidence: WeatherEvidence }) {
  const { t, locale } = useApp()
  const number = new Intl.NumberFormat(locale)
  const time = new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const sky = { clear: 'forecastSkyClear', partlyCloudy: 'forecastSkyPartlyCloudy', mostlyCloudy: 'forecastSkyMostlyCloudy', overcast: 'forecastSkyOvercast' }
  const precipitation = { '0': 'forecastDry', '1': 'forecastTypeRain', '2': 'forecastTypeMix', '3': 'forecastTypeSnow', '4': 'forecastTypeShower' }
  return <p className="weather-reading">
    <span>{t('forecastValid')} <time dateTime={evidence.validAt}>{time.format(new Date(evidence.validAt))}</time></span>
    {evidence.sky && <span>{t(sky[evidence.sky])}</span>}
    {evidence.temperature !== undefined && <span>{number.format(evidence.temperature)} °C</span>}
    <span>{t(evidence.precipitation === null ? 'forecastPrecipitationUnknown' : precipitation[evidence.precipitation])}</span>
    <span>{t('forecastWindSpeed')} {evidence.wind === null ? t('unknown') : number.format(evidence.wind) + ' m/s'}</span>
  </p>
}

function DraftForecast({ trip, day, map }: { trip: Trip; day: Day; map: Map<string, Place> }) {
  const { t, locale } = useApp()
  if (trip.origin !== 'ai' || trip.prefs.catalog !== 'verified') return null
  const checks = trip.weatherChecks?.filter(check => {
    const present = ({ id, place, time, duration }: typeof check.result) =>
      day.items.some(item => item.id === id && item.place === place && item.time === time && item.duration === duration && item.visit !== 'skipped')
    return check.date === day.date && present(check.result) && (!check.swapped || present(check.swapped))
  }) ?? []
  const priority = (check: (typeof checks)[number]) => check.action === 'substituted' || check.action === 'rescheduled' ? 0
    : check.risk === 'clear' ? 2 : 1
  checks.sort((a, b) => priority(a) - priority(b) || a.time.localeCompare(b.time))
  const riskLabels = { clear: 'forecastClear', rain: 'forecastRain', wind: 'forecastWind', rainWind: 'forecastRainWind' }
  const actions = { kept: 'forecastKept', protected: 'forecastProtected', rescheduled: 'forecastRescheduled', substituted: 'weatherIndoor' }
  const name = (id: string) => placeName(map.get(id), locale, t('unknown'))
  const entries = (rows: typeof checks) => <ul className="weather-entries">{rows.map(check =>
    <li key={check.result.id}>
      <div className="actions">
        <strong>{check.time} · {name(check.place)}</strong>
        {check.risk !== 'clear' && <Badge tone="amber">{t(riskLabels[check.risk])}</Badge>}
      </div>
      <ForecastReading evidence={check.evidence}/>
      {check.risk !== 'clear' && <p className="weather-change">
        <strong>{t(actions[check.action])}</strong>
        {check.action === 'substituted' && ' → ' + name(check.result.place)}
        {check.swapped && ' · ' + check.swapped.time + ' ' + name(check.swapped.place) + ' / ' + check.result.time + ' ' + name(check.result.place)}
      </p>}
      <details className="weather-source"><summary>{t('forecastSourceDetails')}</summary>
        <ForecastSource evidence={check.evidence}/>
        {check.laterEvidence && <div><strong>{t('forecastAfter')}</strong><ForecastReading evidence={check.laterEvidence}/>
          <ForecastSource evidence={check.laterEvidence}/></div>}
      </details>
    </li>)}</ul>
  const Icon = checks.some(check => check.evidence.precipitation !== null && check.evidence.precipitation !== '0') ? CloudRain : Cloud
  return <section className="card weather-panel" aria-labelledby="trip-forecast-title">
    <div className="weather-header"><Icon size={22} aria-hidden="true"/>
      <h2 id="trip-forecast-title">{t('forecastDraft')}</h2>
      <span className="muted"><LocalDate value={day.date}/></span>
      {!!checks.length && <Badge tone="green">{t('officialWeather')}</Badge>}
    </div>
    {checks.length ? <>
      {entries(checks.slice(0, 2))}
      {checks.length > 2 && <details className="weather-source"><summary>{t('forecastMoreVisits')} ({checks.length - 2})</summary>
        {entries(checks.slice(2))}
      </details>}
      <p className="muted">{t('forecastScope')}</p>
    </> : <p className="muted">{t('forecastNoDraftData')}</p>}
  </section>
}

export function Trips() {
  const { t, locale, user, places, favoriteIds, sessionLoading, notify } = useApp()
  const [params, setParams] = useSearchParams()
  const tab = params.get('view') ?? 'allTrips'
  const data = useRemote<Trip[]>(user ? '/trips' : null)
  const options = ['allTrips', 'ai', 'manual', 'copied', 'ongoing', 'finished']
  const [drafts, setDrafts] = useState(listDrafts)
  const [deleteError, setDeleteError] = useState('')
  const [deletingTrip, setDeletingTrip] = useState(false)
  function removeDraft(id: string) {
    setDeleteError('')
    if (!clearDraft(id)) { setDeleteError('draftStorageFailed'); return }
    setDrafts(listDrafts())
    notify(t('deletedDraft'))
  }
  async function removeTrip(trip: Trip) {
    setDeleteError('')
    setDeletingTrip(true)
    try {
      await api('/trips/' + trip.id, 'DELETE', { revision: trip.revision })
      data.setData(current => current?.filter(item => item.id !== trip.id))
      notify(t('deletedTrip'))
    } catch (error) {
      const code = (error as { code: string }).code
      setDeleteError(code)
      if (code === 'conflict' || code === 'notFound') data.refresh()
    } finally { setDeletingTrip(false) }
  }
  const favorites = tab === 'favorite'
  const replanning = tab === 'replan'
  const dayCount = new Intl.NumberFormat(locale, { style: 'unit', unit: 'day' })
  return <div className="shell page trips-page">
    <PageHead title={t(replanning ? 'replan' : 'trips')} actions={<Link className="text-link" to="/trips/new"><CalendarPlus size={18}/>{t('manual')}</Link>}/>
    <nav className="actions trips-view" aria-label={t('trips')}>
      <Link className={'button small secondary' + (!favorites ? ' active' : '')} aria-current={!favorites ? 'page' : undefined} to="/trips">{t('savedTrips')}</Link>
      <Link className={'button small secondary' + (favorites ? ' active' : '')} aria-current={favorites ? 'page' : undefined} to="/trips?view=favorite">{t('favorite')}</Link>
    </nav>
    {!favorites && deleteError && <Alert>{t(deleteError)}</Alert>}
    {!favorites && drafts.length > 0 && <section className="trip-list-section">
      <h2>{t('tripDrafts')}</h2>
      <div className="grid three">{drafts.map(draft => {
        const type = t(draft.origin === 'ai' ? 'aiDraft' : draft.origin === 'manual' ? 'manualDraft' : 'tripDrafts')
        const caption = type + ' · ' + dayCount.format(draft.days.length)
        const title = draft.title || t('defaultTitle')
        return <article className="card trip-card" key={draft.id}>
          <p><Badge tone="amber">{caption}</Badge></p>
          <h3>{title}</h3>
          <TripSummary trip={draft} id={'draft-summary-' + draft.id}/>
          <div className="actions">
            <Link className="button primary small" to={draftPath(draft.id)} aria-label={t('resumeDraft') + ' · ' + title + ' · ' + caption}
              aria-describedby={'draft-summary-' + draft.id}>
              {t('resumeDraft')}<Arrow/>
            </Link>
            <Confirm label={t('deleteDraft')} run={() => removeDraft(draft.id)}>
              <strong>{title}</strong><br/>{t('deleteDraftNote')}
            </Confirm>
          </div>
        </article>
      })}</div>
    </section>}
    {sessionLoading && <Load/>}
    {!user && !sessionLoading && <Empty action={<div className="actions">
      <Link className="button primary" to="/login" state={{ back: '/trips' + (replanning ? '?view=replan' : favorites ? '?view=favorite' : '') }}>{t('login')}</Link>
      {!favorites && !drafts.length && <Link className="button secondary" to="/plan">{t('makeTrip')}</Link>}
    </div>}>{t('loginToContinue')}</Empty>}
    {user && favorites && (favoriteIds.length ? <div className="grid three">{places.filter(place => favoriteIds.includes(place.id)).map(place =>
      <PlaceCard key={place.id} place={place}/>)}</div> : <Empty>{t('noResults')}</Empty>)}
    {user && !favorites && <RemoteBlock remote={data}>{trips => {
      const filtered = trips.filter(trip => tab === 'allTrips' || replanning || trip.origin === tab || trip.status === tab)
      return <section className="trip-list-section">
        <h2>{t('savedTrips')}</h2>
        {trips.length > 0 && <details className="trip-filters" open={tab !== 'allTrips' && !replanning ? true : undefined}>
          <summary>{t('moreFilters')}</summary>
          <Select label={t('results')} options={options} value={replanning ? 'allTrips' : tab} onChange={view => setParams({ view })}/>
        </details>}
        {filtered.length ? <div className="grid three">{filtered.map(trip => <TripCard key={trip.id} trip={trip} actions={<>
          <Link className="button small secondary" to={'/community/new?trip=' + trip.id}><Send size={16}/>{t('publish')}</Link>
          <Confirm label={t('deleteTrip')} disabled={deletingTrip} run={() => void removeTrip(trip)}>
            <strong>{trip.title}</strong><br/>{t('deleteTripNote')}
          </Confirm>
        </>}/>)}</div>
          : <Empty action={!drafts.length && !trips.length ? <Link className="button secondary" to="/plan">{t('makeTrip')}</Link>
            : trips.length ? <button className="button secondary" onClick={() => setParams({})}>{t('clear')}</button> : undefined}>
            {t(trips.length ? 'noResults' : drafts.length ? replanning ? 'replanSaveDraft' : 'continueDraftHelp' : 'noTrips')}
          </Empty>}
      </section>
    }}</RemoteBlock>}
  </div>
}

let tripPlaceReturn: { key: string; day: number; y: number } | undefined

export function TripRoute() {
  const { id } = useParams()
  const { t, user, sessionLoading, places, catalogError, reloadCatalog } = useApp()
  const [params] = useSearchParams()
  const dayNumber = Number(params.get('day'))
  const location = useLocation()
  const returning = tripPlaceReturn?.key === location.key ? tripPlaceReturn : undefined
  const initialDay = returning?.day ?? (Number.isSafeInteger(dayNumber) && dayNumber > 0 ? dayNumber - 1 : 0)
  const fromState = location.state as { draft?: Trip; warnings?: Warning[] } | null
  const data = useRemote<Trip>(id && user ? '/trips/' + id : null)
  if (!id) {
    if (params.get('place') && !places.length) return <div className="shell page">{catalogError ? <Alert retry={reloadCatalog}>{t(catalogError)}</Alert> : <Load/>}</div>
    const draftId = params.get('id')
    if (params.has('draft')) {
      const fallback = draftId && !draftWasRemoved(draftId) && fromState?.draft?.id === draftId ? fromState.draft : undefined
      const restored = savedDraft(draftId ?? undefined) ?? fallback
      if (restored) {
        const generated = fallback && tripSchema.safeParse({ ...fallback, updated: restored.updated })
        return <TripEditor key={restored.id} initial={restored} initialDay={initialDay} returnScroll={returning?.y} initialWarnings={fromState?.warnings}
          fresh={restored.origin === 'ai' && !!generated?.success && JSON.stringify(restored) === JSON.stringify(generated.data)}/>
      }
      return <div className="shell page"><Empty action={<Link className="button primary" to="/trips">{t('trips')}</Link>}>{t('notFound')}</Empty></div>
    }
    return <NewTrip key={location.key} place={places.find(place => place.id === params.get('place'))}/>
  }
  if (!user) return <div className="shell page">{sessionLoading ? <Load/> : <Empty action={<Link className="button primary" to="/login" state={{ back: location.pathname + location.search }}>{t('login')}</Link>}>{t('loginToContinue')}</Empty>}</div>
  return <RemoteBlock remote={data}>{trip => <TripEditor key={trip.id + ':' + trip.revision} initial={trip} initialDay={initialDay} returnScroll={returning?.y} updateRemote={data.setData} refresh={data.refresh}/>}</RemoteBlock>
}

function NewTrip({ place }: { place?: Place }) {
  const { t, runtime, runtimeError, reloadRuntime } = useApp()
  const [empty] = useState(() => newManualDraft(t('defaultTitle'), place))
  useEffect(() => {
    if (place) saveDraft(empty)
  }, [empty, place])
  if (!runtime) return <div className="shell page">{runtimeError ? <Alert retry={reloadRuntime}>{t(runtimeError)}</Alert> : <Load/>}</div>
  const draft = { ...empty, prefs: { ...empty.prefs, catalog: place?.state ?? (runtime.production ? 'verified' as const : 'demo' as const) } }
  return <Navigate replace to={draftPath(draft.id)} state={{ draft }}/>
}

function TripEditor({ initial, initialWarnings = [], initialDay = 0, returnScroll, fresh = false, updateRemote, refresh }: {
  initial: Trip; initialDay?: number; returnScroll?: number; fresh?: boolean; initialWarnings?: Warning[]; updateRemote?: (trip: Trip) => void; refresh?: () => void
}) {
  const { t, locale, places, user, notify, catalogError, reloadCatalog, runtime } = useApp()
  const [trip, setTrip] = useState(initial)
  const [lastSaved, setLastSaved] = useState(initial)
  const [draftStored, setDraftStored] = useState(() => Boolean(!initial.revision && savedDraft(initial.id)))
  const location = useLocation()
  useEffect(() => {
    if (returnScroll === undefined) return
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, returnScroll)
      if (tripPlaceReturn?.key === location.key) tripPlaceReturn = undefined
    })
    return () => cancelAnimationFrame(frame)
  }, [location.key, returnScroll])
  const [day, setDay] = useState(initialDay)
  const [selected, select] = useState('')
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const [adding, setAdding] = useState(false)
  const [showOptions, setShowOptions] = useState(initial.origin === 'manual' && initial.revision === 0)
  const [modal, setModal] = useState<'redesign' | 'replan' | 'share' | 'history' | null>(null)
  const [removeItem, setRemoveItem] = useState<string | null>(null)
  const [mobileView, setMobileView] = useState('list')
  const [generatedWarnings, setGeneratedWarnings] = useState(() => initialWarnings.filter(({ key }) =>
    !['overlap', 'deadlineConflict', 'hoursConflict', 'hoursUnknown', 'longLeg', 'budgetConflict'].includes(key)))
  const [busByDate, setBusByDate] = useState<Record<string, { key: string; result?: CheckedBusRoute }>>({})
  const busKey = useBusKey()
  const [adjustments, setAdjustments] = useState<string[]>([])
  const [gapNotice, setGapNotice] = useState('')
  const [lunchNoGap, setLunchNoGap] = useState(false)
  const canAutoFit = useRef(fresh)
  const nav = useNavigate()
  const anchorState = usePrivateAnchors(trip.prefs)
  const map = byPlace([...places, ...anchorState.places])
  const index = Math.min(day, trip.days.length - 1)
  const current = trip.days[index]
  const roads = useRoadRoute(current, trip.prefs, Boolean(runtime?.directions && user && places.length && !anchorState.loading), autoFitRoads)
  const timeAdjustment = fitDayTimes(current, trip.prefs, map, roads.legs)
  const segments = route(current, map, trip.prefs, roads.legs)
  const travel = summarizeLegs(segments)
  const finalLeg = segments.find(leg => !leg.item)
  function busArrivalKey(day: Day, segment: typeof finalLeg) {
    if (!busKey || trip.prefs.mode !== 'transit' || !segment) return ''
    const points = [anchorPlace(map, segment.from), anchorPlace(map, segment.to)]
    return JSON.stringify([day.date, ...points.map(point => [point?.id, point?.lat, point?.lng])])
  }
  const arrivalKey = busArrivalKey(current, finalLeg)
  const checkedBus = arrivalKey && busByDate[current.date]?.key === arrivalKey ? busByDate[current.date].result : undefined
  const lastEnd = current.items.filter(item => item.visit !== 'skipped')
    .reduce((end, item) => Math.max(end, asMinutes(item.time) + item.duration), 0) || 9 * 60
  const cutoff = dayDeadline(current.date, trip.prefs)
  const arrivalMinutes = checkedBus?.route.total ?? finalLeg?.minutes
  const arrival = arrivalMinutes != null ? lastEnd + arrivalMinutes : null
  const arrivalBasis = checkedBus ? t('arrivalBusChecked') + ' ' + checkedBus.checked + ' KST'
    : t(finalLeg?.state === 'live' || finalLeg?.state === 'cached' ? 'roadChecked' : 'estimated')
  const lateArrival = trip.prefs.dailyAnchors && finalLeg && arrival !== null && arrival > cutoff
  const destination = dayAnchors(current.date, trip.prefs).to
  const finalDeadline = trip.prefs.dailyAnchors && current.date === trip.prefs.end && trip.prefs.arrivalBy && destination
  const freeFrom = destination ? arrival : lastEnd
  const showFreeTime = trip.origin === 'ai' && current.items.some(item => item.visit === 'pending')
    && freeFrom !== null && cutoff - freeFrom >= 60
  const saved = trip.revision > 0
  const dirty = JSON.stringify(trip) !== JSON.stringify(lastSaved)
  const leavingAfterCommit = useRef(false)
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    saved && dirty && !leavingAfterCommit.current && currentLocation.pathname !== nextLocation.pathname)
  const warnings = [...generatedWarnings, ...constraints(trip, map, roads.legsForDay, value => {
    const stored = busByDate[value.date]
    if (!stored?.result) return
    const final = route(value, map, trip.prefs).find(segment => !segment.item)
    if (stored.key === busArrivalKey(value, final)) return stored.result.route.total
  })]
  const missingRequired = trip.origin === 'ai' ? trip.prefs.required.filter(id =>
    !trip.days.some(value => value.items.some(item => item.place === id && item.visit !== 'skipped'))) : []
  const requiredWarningKeys = ['seasonUnavailable', 'requiredHoursConflict', 'arrivalRequiredConflict', 'requiredConflict']
  const otherIssues = warnings.filter(({ key, place }) => !place || !missingRequired.includes(place) || !requiredWarningKeys.includes(key))
  const remaining = current.items.filter(item => item.visit === 'pending' && item.place)
  useEffect(() => {
    if (!dirty || (!saved && draftStored)) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, draftStored, saved])
  function autoFitRoads(legs: RoadLeg[]) {
    if (!canAutoFit.current || anchorState.failed) return
    const adjusted = fitDayTimes(current, trip.prefs, map, legs, true)
    if (adjusted === current) return
    const next = { ...trip, days: trip.days.map((value, i) => i === index ? adjusted : value) }
    if (!saveDraft(next)) return
    setDraftStored(true)
    setTrip(next)
    setLastSaved(next)
    setAdjustments(dates => [...new Set([...dates, current.date])])
  }
  function update(next: Trip) {
    canAutoFit.current = false
    setAdjustments([])
    setGapNotice('')
    setLunchNoGap(false)
    const stored = !next.revision && next !== trip ? saveDraft(next) : false
    if (!next.revision && next !== trip) setDraftStored(stored)
    setTrip(next)
    setGeneratedWarnings([])
    return stored
  }
  function updateDay(change: (day: Day) => Day) {
    update({ ...trip, days: trip.days.map((value, i) => i === index ? change(value) : value) })
  }
  function updateItem(id: string, patch: Partial<Item>) {
    const checkIn = current.items.some(item => item.id === id && item.place === privateStayId) ? patch.time : undefined
    if (checkIn && checkIn > '23:39') return
    update({
      ...trip, prefs: checkIn ? { ...trip.prefs, checkInAt: checkIn } : trip.prefs,
      days: trip.days.map((value, i) => i === index
        ? { ...value, items: value.items.map(item => item.id === id ? { ...item, ...patch } : item) } : value),
    })
  }
  function move(id: string, direction: number) {
    updateDay(value => {
      const items = [...value.items]
      const from = items.findIndex(item => item.id === id)
      const to = from + direction
      if (!items[to]) return value
      const [first, second] = [items[from], items[to]]
      items[from] = { ...second, time: first.time }
      items[to] = { ...first, time: second.time }
      return { ...value, items }
    })
  }
  function resize(increment: number) {
    const days = [...trip.days]
    if (increment > 0 && days.length < 14) days.push({ date: addDays(days.at(-1)!.date, 1), items: [] })
    const removed = increment < 0 && days.length > 1 ? days.splice(index, 1)[0] : undefined
    const nextPrefs = removed && !index ? { ...trip.prefs, pickupPoint: undefined, checkInAt: undefined } : trip.prefs
    const normalized = days.map((entry, i) => ({ ...entry, date: addDays(trip.prefs.start, i) }))
    update({ ...trip, days: normalized, prefs: { ...nextPrefs, end: normalized.at(-1)!.date } })
  }
  function prefs(prefs: Preferences) {
    const days = trip.days.map((value, i) => ({
      ...value, date: addDays(prefs.start, i),
      items: value.items.filter(item => (item.place !== privatePickupId || prefs.pickupPoint) && (item.place !== privateStayId || prefs.lodging)),
    }))
    update({ ...trip, prefs: { ...prefs, end: days.at(-1)!.date }, days })
  }
  async function commit(method: 'save' | 'delete' | 'duplicate') {
    canAutoFit.current = false
    setError('')
    if (!user) {
      if (!saveDraft(trip)) { setError('draftStorageFailed'); return }
      nav('/login', { state: { back: draftPath(trip.id) + (index ? '&day=' + (index + 1) : ''), savingTrip: true } })
      return
    }
    if (method !== 'delete' && !tripSchema.safeParse(trip).success) { setError('invalid'); return }
    setWorking(true)
    try {
      if (method === 'delete') {
        await api('/trips/' + trip.id, 'DELETE', { revision: trip.revision })
        leavingAfterCommit.current = true
        nav('/trips')
        return
      }
      const next = method === 'duplicate' ? { ...trip, id: crypto.randomUUID(), revision: 0, run: null } : trip
      const updating = next.revision > 0
      const value = await api<Trip>(updating ? '/trips/' + next.id : '/trips', updating ? 'PATCH' : 'POST', next)
      setTrip(value); setLastSaved(value)
      if (updating) updateRemote?.(value)
      else {
        if (method === 'save') clearDraft(value.id)
        leavingAfterCommit.current = true
        nav('/trips/' + value.id, { replace: method === 'save' })
      }
      notify(t('tripSaved'))
    } catch (error) {
      setError((error as { code: string }).code)
    } finally { setWorking(false) }
  }
  function apply(value: Trip) {
    setModal(null); setTrip(value); setLastSaved(value); updateRemote?.(value); notify(t('success'))
  }
  async function regenerate() {
    if (!tripSchema.safeParse(trip).success) { setError('invalid'); return }
    canAutoFit.current = false
    setWorking(true)
    setError('')
    setGapNotice('')
    try {
      const output = await api<{ trip: Trip; warnings: Warning[] }>('/plans/generate', 'POST', {
        prefs: trip.prefs, title: trip.title, key: crypto.randomUUID(),
      })
      const used = new Set(trip.days.flatMap(value => value.items.map(item => item.place).filter(Boolean)))
      const days = trip.days.map((value, i) => {
        if (value.items.length >= 30 || value.items.some(item => item.locked || item.visit !== 'pending')) return value
        const extras = output.trip.days[i]?.items.filter(item => item.place && !used.has(item.place)) ?? []
        if (!value.items.length) {
          extras.forEach(item => used.add(item.place))
          return { ...value, items: extras }
        }
        const last = value.items.at(-1)!
        const extra = extras[0]
        if (!extra) return value
        const next = { ...value, items: [...value.items, extra] }
        const incoming = route(next, map, trip.prefs).find(leg => leg.item === extra.id)
        if (incoming?.minutes === null) return value
        const start = Math.max(asMinutes(extra.time), asMinutes(last.time) + last.duration + Math.max(25, incoming?.minutes ?? 0))
        const finishBy = dayDeadline(value.date, trip.prefs)
        if (start + extra.duration > finishBy) return value
        const candidate = { ...value, items: [...value.items, { ...extra, time: minutes(start) }] }
        const issues = constraints({ ...trip, days: [candidate], prefs: { ...trip.prefs, required: [], budget: null } }, map)
        if (issues.some(({ key }) => ['overlap', 'hoursConflict', 'deadlineConflict', 'seasonUnavailable'].includes(key))) return value
        used.add(extra.place)
        return candidate
      })
      const next = { ...trip, days }
      const count = cost(next, map).over ? 0 : days.reduce((sum, value, i) => sum + value.items.length - trip.days[i].items.length, 0)
      if (count > 0) update(next)
      setGapNotice(count > 0 ? t('gapAdded') + ' · ' + count : t('gapNoCandidate'))
    } catch (error) { setError((error as { code: string }).code) }
    finally { setWorking(false) }
  }
  const newManual = trip.origin === 'manual' && !saved
  const timeWarnings = otherIssues.filter(({ key }) => ['overlap', 'deadlineConflict', 'arrivalRequiredConflict', 'requiredConflict', 'hoursConflict', 'islandConflict', 'seasonUnavailable', 'preserveConflict'].includes(key))
  const mealWarningKeys = ['mealWindowUnavailable', 'mealBudgetUnavailable']
  const otherWarnings = otherIssues.filter(({ key }) => key !== 'hoursUnknown' && !mealWarningKeys.includes(key)
    && !timeWarnings.some(warning => warning.key === key))
  const needsLunch = trip.origin === 'ai' && trip.prefs.breaks &&
    current.items.some(item => item.visit !== 'skipped' && item.place && !isTravelAnchor(item.place)) &&
    !current.items.some(item => item.kind === 'meal' && item.visit !== 'skipped' && asMinutes(item.time) >= 690 &&
      asMinutes(item.time) + item.duration <= 840)
  const lunchBudget = generatedWarnings.some(warning => warning.key === 'mealBudgetUnavailable' && warning.date === current.date)
  function addLunch() {
    const duration = 30
    const active = current.items.filter(item => item.visit !== 'skipped').sort((a, b) => a.time.localeCompare(b.time))
    let previousEnd = 690
    for (const item of [...active, null]) {
      const buffer = item ? segments.find(segment => segment.item === item.id)?.minutes ?? 0 : arrivalMinutes ?? 0
      const limit = Math.min(840, (item ? asMinutes(item.time) : cutoff) - buffer)
      if (previousEnd + duration <= limit && current.items.length < 30) {
        const meal = { ...itemAt(null, previousEnd, 'meal'), duration }
        setError('')
        updateDay(value => ({ ...value, items: [...value.items, meal].sort((a, b) => a.time.localeCompare(b.time)) }))
        return
      }
      if (item) previousEnd = Math.max(previousEnd, asMinutes(item.time) + item.duration)
    }
    setLunchNoGap(true)
  }
  const toolbar = (
    <section className="card panel toolbar-panel">
      <div className="editor-toolbar">
        <button className="button small secondary" onClick={() => setShowOptions(!showOptions)} aria-expanded={showOptions}><CalendarPlus size={16}/>{t('basic')}</button>
        <button className="button small secondary" onClick={() => resize(1)} disabled={trip.days.length === 14}><Plus size={16}/>{t('addDay')}</button>
        {trip.days.length > 1 && <Confirm label={t('removeDay')} run={() => resize(-1)}/>}
        {!saved && trip.origin === 'ai' && <button className="button small secondary" onClick={() => void regenerate()} disabled={working}><Sparkles size={16}/>{t('fillGaps')}</button>}
        {saved && <>
          <button className="button small secondary" disabled={dirty} onClick={() => setModal('replan')}><Route size={16}/>{t('replan')}</button>
          <button className="button small secondary" disabled={dirty} onClick={() => setModal('share')}><Link2 size={16}/>{t('share')}</button>
          {dirty ? <button className="button small secondary" disabled title={t('saveFirst')}><Send size={16}/>{t('publish')}</button>
            : <Link className="button small secondary" to={'/community/new?trip=' + trip.id}><Send size={16}/>{t('publish')}</Link>}
          <button className="button small secondary" onClick={() => setModal('history')} disabled={dirty}>{t('revision')}</button>
          <button className="button small secondary" onClick={() => void commit('duplicate')} disabled={working}><Copy size={16}/>{t('duplicate')}</button>
          <Confirm label={t('remove')} run={() => void commit('delete')}/>
        </>}
      </div>
      {dirty && saved && <p className="muted">{t('saveFirst')}</p>}
      {!saved && trip.origin === 'ai' && <p className="muted">{t('generatePreserved')}</p>}
      {gapNotice && <p className="notice" role="status">{gapNotice}</p>}
      {showOptions && <div className="form-grid settings-grid">
        <Field label={t('title')}><input maxLength={100} value={trip.title} onChange={e => update({ ...trip, title: e.target.value })}/></Field>
        <Field label={t('start')}><input type="date" min="2000-01-01" max="2100-12-17" value={trip.prefs.start}
          onChange={e => { if (e.target.value && e.target.value.length === 10) prefs({ ...trip.prefs, start: e.target.value }) }}/></Field>
        {!trip.prefs.pickupPoint && <PlacePicker label={t('from')} searchLabel={t('plannerDepartureSearch')} choices={places} quickPlaces={trip.prefs.dailyAnchors ? transportAnchors : undefined}
          value={trip.prefs.from} change={from => prefs({ ...trip.prefs, from, departurePoint: from ? undefined : trip.prefs.departurePoint })}/>}
        <PlacePicker arrival label={t('to')} searchLabel={t('lastArrivalSearch')} choices={places} quickPlaces={trip.prefs.dailyAnchors ? transportAnchors : undefined}
          value={trip.prefs.to} change={to => prefs({ ...trip.prefs, to, returnPoint: undefined })}/>
        {trip.prefs.dailyAnchors && <details className="picker full">
          <summary>{t('privateLocations')}</summary>
          {trip.prefs.pickupPoint ? <>
            <p className="muted">{t('pickupStartsTrip')}</p>
            <PrivateAnchorPicker scope="pickup" value={trip.prefs.pickupPoint} change={pickupPoint => prefs({ ...trip.prefs, pickupPoint })}/>
          </> : <PrivateAnchorPicker scope="departure" value={trip.prefs.departurePoint}
            change={departurePoint => prefs({ ...trip.prefs, departurePoint, from: departurePoint ? null : trip.prefs.from })}/>}
          <PrivateAnchorPicker scope="lodging" value={trip.prefs.lodging}
            change={lodging => prefs({ ...trip.prefs, lodging, stay: lodging ? null : trip.prefs.stay, checkInAt: lodging ? trip.prefs.checkInAt : undefined })}/>
          <PrivateAnchorPicker scope="arrival" carReturn={trip.prefs.mode === 'car'} value={trip.prefs.returnPoint}
            change={returnPoint => prefs({ ...trip.prefs, returnPoint, to: returnPoint ? null : trip.prefs.to })}/>
        </details>}
        <Select label={t('mode')} value={trip.prefs.mode} options={modes} onChange={mode => prefs({ ...trip.prefs, mode: mode as Preferences['mode'], pickupPoint: mode === 'car' ? trip.prefs.pickupPoint : undefined })}/>
        <Select label={t('visit')} value={trip.status} options={['planned', 'ongoing', 'finished']} onChange={status => update({ ...trip, status: status as Trip['status'] })}/>
      </div>}
    </section>
  )
  return <div className="shell page editor">
    {blocker.state === 'blocked' && <Modal title={t('leaveUnsavedTitle')} onClose={blocker.reset}>
      <p>{t('leaveUnsavedDescription')}</p>
      <div className="actions">
        <button className="button secondary" onClick={blocker.reset}>{t('continueEditing')}</button>
        <button className="button danger-fill" onClick={blocker.proceed}>{t('leaveWithoutSaving')}</button>
      </div>
    </Modal>}
    <Link className="text-link back-link" to="/trips"><ArrowLeft size={17}/>{t('trips')}</Link>
    <PageHead title={trip.title || t('defaultTitle')} eyebrow={<Badge tone="green">{t(trip.origin === 'ai' ? 'ruleEngine' : runtime?.production ? 'productionMode' : 'demoMode')}</Badge>}
      actions={<button className="button primary" onClick={() => void commit('save')} disabled={working}><Save size={17}/>{t('save')}</button>}>
      {t(trip.status)} · {t(trip.prefs.mode)} · {trip.days.length} {t('days')}
    </PageHead>
    {trip.sourcePost && <Link className="text-link" to={'/community/' + trip.sourcePost}>{t('sourcePost')}<Arrow/></Link>}
    <Alert>{error ? t(error) : ''}</Alert>
    {error === 'conflict' && <button className="button secondary" onClick={() => refresh?.()}>{t('refreshConflict')}</button>}
    {catalogError && <Alert retry={reloadCatalog}>{t(catalogError)}</Alert>}
    {!saved && <p className={draftStored ? 'muted' : 'unsaved'} role="status">
      {t(draftStored ? 'browserDraftStored' : dirty ? 'unsaved' : 'browserDraftNotStored')}{' · '}{t(user ? 'accountSaveHint' : 'loginSaveHint')}
    </p>}
    {saved && dirty && <p className="unsaved" role="status">{t('unsaved')}</p>}
    {(timeWarnings.length > 0 || missingRequired.length > 0) && <section className="time-warnings" aria-labelledby="time-warning-title">
      <h2 id="time-warning-title">{t('timeWarnings')}</h2>
      <Warnings warnings={timeWarnings}/>
      {missingRequired.length > 0 && <div className="notice">
        <div className="form-stack">
          <strong>{t('missingRequiredTitle')}</strong>
          <ul>{missingRequired.map(id => {
            const reason = requiredWarningKeys.find(key => warnings.some(warning => warning.key === key && warning.place === id))
            const hint = reason === 'requiredHoursConflict' || reason === 'seasonUnavailable' ? 'missingRequiredDates'
              : reason === 'arrivalRequiredConflict' ? 'missingRequiredArrival' : 'missingRequiredTravel'
            return <li key={id}><strong>{placeName(map.get(id), locale, id)}</strong> · {t(hint)}</li>
          })}</ul>
          <div className="actions"><button className="text-button" type="button" onClick={() => {
            writeLocal('jeju.planPrefs', trip.prefs)
            nav(trip.prefs.catalog === 'verified' ? '/plan?catalog=verified' : '/plan', { state: { reviewRequired: true } })
          }}>{t('reviewRequiredConditions')}<Arrow/></button></div>
        </div>
      </div>}
    </section>}
    {newManual && toolbar}
    <div className="results-bar"><DayTabs count={trip.days.length} day={index} setDay={i => { setDay(i); select(''); setLunchNoGap(false) }}/><span className="muted"><LocalDate value={current.date}/></span></div>
    {trip.origin === 'ai' && <div className="actions">
      <button className="button secondary" disabled={working} onClick={() => { canAutoFit.current = false; setModal('redesign') }}>
        <Route size={17}/>{t('redesignOptions')}
      </button>
      {trip.prefs.checkInAt && <span className="muted">{t('lodgingCheckIn')} {trip.prefs.checkInAt}</span>}
    </div>}
    {anchorState.loading && <p className="muted" role="status">{t('anchorLoading')}</p>}
    {anchorState.failed && <Alert>{t('anchorResolveFailed')}</Alert>}
    {lateArrival && <Alert>{t('arrivalSegmentLate')} · {anchorLabel(map, finalLeg.from, trip.prefs, locale)}
      {' → '}{anchorLabel(map, destination, trip.prefs, locale)} · {t('arrivalBy')} {minutes(cutoff)}
      {' · '}{t('arrivalExpected')} {minutes(arrival % 1440)}{arrival >= 1440 && ' (' + t('nextDay') + ')'} · {arrivalBasis}</Alert>}
    {finalDeadline && arrival === null && !anchorState.loading && <Alert>{t('arrivalUnconfirmed')} · {anchorLabel(map, destination, trip.prefs, locale)}</Alert>}
    {finalDeadline && arrival !== null && arrival <= cutoff && <p className="notice">
      {t('arrivalExpected')} {minutes(arrival)} · {t('arrivalBuffer')} {cutoff - arrival} {t('minute')} · {arrivalBasis}
    </p>}
    {adjustments.includes(current.date) && <p className="notice" role="status">{t('roadTimesAdjusted')}</p>}
    {timeAdjustment !== current && <button type="button" className="button secondary" disabled={working}
      onClick={() => updateDay(() => timeAdjustment)}>{t('adjustDayTimes')}</button>}
    {(roads.loading || roads.failed) && <p className="road-lookup-status muted" role="status">{t(roads.failed ? 'roadUnavailable' : 'roadLoading')}</p>}
    <DraftForecast trip={trip} day={current} map={map}/>
    <div className="segmented mobile-map-switch">
      <button aria-pressed={mobileView === 'list'} onClick={() => setMobileView('list')}>{t('list')}</button>
      <button aria-pressed={mobileView === 'map'} onClick={() => setMobileView('map')}><MapIcon size={17}/>{t('map')}</button>
    </div>
    <div className={'map-layout editor-layout mobile-' + mobileView}>
      <section className="card panel timeline-panel">
        <h2>{t('timeline')}</h2>
        {needsLunch && <div className="notice">
          <div className="form-stack">
            <strong>{locale === 'en' ? 'Day ' + (index + 1) : (index + 1) + t('day')} · {t('lunchMissingToday')}</strong>
            {lunchBudget ? <p>{t('lunchBudgetToday')}</p> : <div className="actions">
              <button type="button" className="text-button" onClick={addLunch}>{t('addLunchSlot')}</button>
            </div>}
            {lunchNoGap && <p role="status">{t('lunchNoGap')}</p>}
          </div>
        </div>}
        {trip.status === 'ongoing' && <div className="notice travel-mode"><CheckIcon size={17}/><div><strong>{t('todayRemaining')} {remaining.length}</strong>
          <p>{t('nextStop')}: {remaining[0]?.time ?? '—'} {placeName(remaining[0]?.place ? map.get(remaining[0].place) : undefined, locale, '')}</p>
          <p>{t('visitMinutes')}: {current.items.filter(item => item.visit === 'pending').reduce((sum, item) => sum + item.duration, 0)} {t('minute')}</p>
          <p>{t('safeDriving')}</p></div></div>}
        <Timeline roads={roads.legs} busArrival={arrivalKey ? { result: checkedBus, change: result =>
          setBusByDate(previous => ({ ...previous, [current.date]: { key: arrivalKey, result } })) } : undefined} day={current} prefs={trip.prefs} map={map} selected={selected} select={select} editing
          onOpenPlace={event => {
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
            tripPlaceReturn = { key: location.key, day: index, y: window.scrollY }
          }}
          change={updateItem} move={move} remove={setRemoveItem} dayCount={trip.days.length} dayIndex={index}
          onMoveDay={(id, to) => {
            if (to === index || trip.days[to].items.length >= 30) return
            const item = current.items.find(item => item.id === id)
            if (!item) return
            const days = trip.days.map((value, i) => i === index ? { ...value, items: value.items.filter(item => item.id !== id) }
              : i === to ? { ...value, items: [...value.items, item].sort((a, b) => a.time.localeCompare(b.time)) } : value)
            update({ ...trip, days }); setDay(to)
          }}
          emptyAction={<button className="button primary" onClick={() => setAdding(true)}><Plus size={17}/>{t('firstPlace')}</button>}/>
        {showFreeTime && <p className="notice">{t('unplannedTime')} · {minutes(freeFrom)}–{minutes(cutoff)}</p>}
        {!!current.items.length && <button className="button secondary" onClick={() => setAdding(true)}><Plus size={17}/>{t('addPlace')}</button>}
      </section>
      <aside className="editor-map"><DayMap map={map} roads={roads.legs} day={current} prefs={trip.prefs} selected={selected} select={id => {
        select(id)
        document.getElementById('stop-' + id)?.scrollIntoView({ block: 'nearest' })
      }}/><div className="map-caption"><span>{t('mode')}: {t(trip.prefs.mode)}</span><TravelNote travel={travel}/></div></aside>
    </div>
    <div className="trip-summary">
      {!newManual && toolbar}
      <Warnings warnings={otherWarnings}/>
      {warnings.some(warning => warning.key === 'budgetConflict') && <Link className="text-link" to="/explore?needs=free">{t('addFree')}<Arrow/></Link>}
      <CostPanel trip={trip} travel={travel} map={map}/>
    </div>
    {adding && <AddStop initialCatalog={trip.prefs.catalog} onClose={() => setAdding(false)} select={(place, kind) => {
      if (place) {
        const updated = addToDraft(trip, index, place)
        if (updated === trip) setError(current.items.length >= 30 ? 'addTripDayFull' : 'addTripDayNoTime')
        else {
          setError('')
          update(updated)
        }
      }
      else updateDay(value => ({
        ...value, items: value.items.length < 30 ? [...value.items, itemAt(null, value.items.at(-1)
          ? asMinutes(value.items.at(-1)!.time) + value.items.at(-1)!.duration : 9 * 60, kind ?? 'rest')] : value.items,
      }))
      setAdding(false)
    }}/>}
    {removeItem && <Modal title={t('remove')} onClose={() => setRemoveItem(null)}><p>{t('confirmDelete')}</p>
      <div className="actions"><button className="button secondary" onClick={() => setRemoveItem(null)}>{t('cancel')}</button>
        <button className="button danger-fill" onClick={() => { updateDay(value => ({ ...value, items: value.items.filter(item => item.id !== removeItem) })); setRemoveItem(null) }}>{t('remove')}</button></div></Modal>}
    {modal === 'redesign' && <RedesignModal trip={trip} map={map} close={() => setModal(null)} apply={(value, notes) => {
      const stored = update(value)
      setGeneratedWarnings(notes.filter(({ key }) =>
        !['overlap', 'deadlineConflict', 'hoursConflict', 'hoursUnknown', 'longLeg', 'budgetConflict'].includes(key)))
      setModal(null)
      setError('')
      select('')
      if (value.prefs.checkInAt !== trip.prefs.checkInAt) setDay(0)
      notify(t(saved ? 'redesignSave' : stored ? 'browserDraftStored' : 'draftStorageFailed'))
    }}/>}
    {modal === 'replan' && <ReplanModal trip={trip} index={index} close={() => setModal(null)} apply={apply}/>}
    {modal === 'share' && <ShareModal trip={trip} close={() => setModal(null)}/>}
    {modal === 'history' && <HistoryModal trip={trip} close={() => setModal(null)} apply={apply}/>}
  </div>
}
function AddStop({ onClose, select, initialCatalog }: { initialCatalog?: Place['state']; onClose: () => void; select: (place: Place | null, kind?: 'meal' | 'rest') => void }) {
  const { t, locale, places, runtime } = useApp()
  const [query, setQuery] = useState('')
  const [catalog, setCatalog] = useState<Place['state']>(initialCatalog ?? 'demo')
  const list = places.filter(place => place.state === (runtime?.production ? 'verified' : catalog) && Object.values(place.names).join(' ').toLowerCase().includes(query.toLowerCase().trim())).slice(0, 15)
  return <Modal title={t('addPlace')} onClose={onClose}>
    {!runtime?.production && <Select label={t('catalogMode')} value={catalog} options={['demo', 'verified']} onChange={value => setCatalog(value as Place['state'])}/>}
    <SearchBox label={t('search')} placeholder={t('defaultPlaceSearch')} value={query} change={setQuery}/>
    {!list.length && <Empty>{t('noResults')}</Empty>}
    <div className="picker-results">{list.map(place => <button className="place-option" onClick={() => select(place)} key={place.id}>
      <span><strong>{placeName(place, locale)}</strong><small>{t(place.region)} · {t(place.category)}{place.island ? ' · ' + t('islandConflict') : ''}</small></span><Plus size={17}/>
    </button>)}</div>
    <div className="actions"><button className="button secondary" onClick={() => select(null, 'rest')}><Plus size={17}/>{t('rest')}</button>
      <button className="button secondary" onClick={() => select(null, 'meal')}><Plus size={17}/>{t('meal')}</button></div>
  </Modal>
}
function RedesignModal({ trip, map, close, apply }: {
  trip: Trip; map: Map<string, Place>; close: () => void; apply: (trip: Trip, warnings: Warning[]) => void
}) {
  const { t, locale } = useApp()
  const dayLabel = (day: number) => locale === 'en' ? 'Day ' + day : day + t('day')
  const addressSettings = useRef<HTMLDetailsElement>(null)
  const [lodging, setLodging] = useState(trip.prefs.lodging)
  const [checkIn, setCheckIn] = useState(trip.prefs.checkInAt ?? '')
  const [excluded, setExcluded] = useState<string[]>([])
  const [proposal, setProposal] = useState<{ trip: Trip; warnings: Warning[] }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const oldItems = trip.days.flatMap(day => day.items)
  const pastPlaces = new Set(oldItems.filter(item => item.visit !== 'pending').map(item => item.place))
  const choices = new Map<string, number[]>()
  trip.days.forEach((day, index) => {
    for (const item of day.items) {
      if (!item.place || !map.has(item.place) || isTravelAnchor(item.place) || pastPlaces.has(item.place)) continue
      const days = choices.get(item.place) ?? []
      if (!days.includes(index + 1)) choices.set(item.place, [...days, index + 1])
    }
  })
  const fixedCheckIn = oldItems.some(item => item.place === privateStayId && item.visit !== 'pending')
  const exclude = [...new Set([...trip.prefs.exclude, ...excluded])]
  const nextPrefs: Preferences = {
    ...trip.prefs,
    dailyAnchors: lodging ? true : trip.prefs.dailyAnchors,
    lodging,
    stay: lodging ? null : trip.prefs.stay,
    checkInAt: checkIn || undefined,
    required: trip.prefs.required.filter(id => !excluded.includes(id)),
    exclude,
  }
  const changed = excluded.length > 0 || nextPrefs.checkInAt !== trip.prefs.checkInAt
    || JSON.stringify(lodging) !== JSON.stringify(trip.prefs.lodging)
  const lodgingChanged = lodging !== trip.prefs.lodging
  const anchors = usePrivateAnchors({
    ...trip.prefs, lodging: proposal && lodgingChanged ? proposal.trip.prefs.lodging : undefined,
    returnPoint: undefined, departurePoint: undefined, pickupPoint: undefined,
  })
  const afterMap = new Map(map)
  if (lodgingChanged) afterMap.delete(privateStayId)
  for (const place of anchors.places) afterMap.set(place.id, place)

  async function preview() {
    setError('')
    if (checkIn && !lodging) {
      const settings = addressSettings.current
      if (settings) {
        settings.open = true
        settings.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
      }
      setError('checkInNeedsLodging')
      return
    }
    if (!preferencesSchema.safeParse(nextPrefs).success) { setError(checkIn > '23:39' ? 'lateCheckIn' : 'invalid'); return }
    setBusy(true)
    try {
      const result = await api<{ trip: Trip; warnings: Warning[] }>('/plans/generate', 'POST', {
        prefs: nextPrefs, previous: trip, title: trip.title, key: crypto.randomUUID(),
      })
      setProposal(result)
    } catch (error) { setError((error as { code: string }).code) }
    finally { setBusy(false) }
  }

  return <Modal title={t(proposal ? 'compare' : 'redesignOptions')} onClose={close}>
    <Alert>{error ? t(error) : ''}</Alert>
    {proposal ? <>
      <ReplanChanges before={trip} after={proposal.trip} map={map} nextMap={afterMap}/>
      <div className="compare-grid">
        {([{ data: trip, label: 'before', locations: map }, { data: proposal.trip, label: 'after', locations: afterMap }]).map(({ data, label, locations }) =>
          <div className="compare-panel" key={label}>
            <h3>{t(label)}</h3>
            {data.days.map((day, index) => <details key={day.date} open={index === 0}>
              <summary>{dayLabel(index + 1)}</summary>
              <Timeline day={day} prefs={data.prefs} map={locations} selected=""/>
            </details>)}
          </div>)}
      </div>
      <Warnings warnings={proposal.warnings}/>
      <div className="actions">
        <button className="button secondary" onClick={() => setProposal(undefined)}>{t('redesignEdit')}</button>
        <button className="button primary" onClick={() => apply(proposal.trip, proposal.warnings)}>{t('apply')}</button>
      </div>
    </> : <div className="form-stack">
      {fixedCheckIn ? <p>{t('lodgingCheckIn')} {checkIn}</p> : <>
        <details ref={addressSettings} className="picker">
          <summary>{t('redesignLodging')}</summary>
          <PrivateAnchorPicker scope="lodging" value={lodging} change={value => { setLodging(value); if (!value) setCheckIn('') }}/>
        </details>
        <CheckInField value={checkIn} change={setCheckIn} hasLodging={Boolean(lodging)} disabled={busy}/>
      </>}
      <fieldset className="picker">
        <legend>{t('redesignExclude')}</legend>
        <p className="muted">{t('redesignHelp')}</p>
        {exclude.length === 40 && <p className="notice">{t('redesignExcludeLimit')}</p>}
        {choices.size ? <div className="form-stack">{[...choices].map(([id, days]) =>
          <Check key={id} label={placeName(map.get(id), locale) + ' · ' + days.map(dayLabel).join(', ')}
            checked={exclude.includes(id)}
            disabled={busy || trip.prefs.exclude.includes(id) || (exclude.length >= 40 && !excluded.includes(id))}
            onChange={enabled => setExcluded(values => enabled ? [...values, id] : values.filter(value => value !== id))}/>)}</div>
          : <p className="muted">{t('redesignNoChoices')}</p>}
      </fieldset>
      <div className="actions">
        <button className="button secondary" onClick={close}>{t('cancel')}</button>
        <button className="button primary" disabled={!changed || busy} onClick={() => void preview()}>{t(busy ? 'generating' : 'redesignPreview')}</button>
      </div>
    </div>}
  </Modal>
}

function ReplanModal({ trip, index, close, apply }: { trip: Trip; index: number; close: () => void; apply: (trip: Trip) => void }) {
  const { t, places, runtime } = useApp()
  const [value, setValue] = useState<ReplanInput>({ day: index, trigger: 'rain', place: null, delay: 30, now: null })
  const [proposal, setProposal] = useState<Replan | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [prefs, setPrefs] = useState(trip.prefs)
  const [custom, setCustom] = useState(false)
  const map = byPlace(places)
  async function send() {
    setError('')
    if (!proposal && !replanSchema.safeParse({ ...value, preferences: custom ? prefs : undefined }).success) { setError('invalid'); return }
    if (!proposal && (value.trigger === 'closure' || value.trigger === 'crowd') && !value.place) { setError('invalid'); return }
    setBusy(true)
    try {
      if (proposal) apply(await api<Trip>('/trips/' + trip.id + '/replan/apply', 'POST', { proposal: proposal.id }))
      else setProposal(await api<Replan>('/trips/' + trip.id + '/replan', 'POST', { ...value, preferences: custom ? prefs : undefined }))
    } catch (error) { setError((error as { code: string }).code) }
    finally { setBusy(false) }
  }
  const useOfficial = value.trigger === 'rain' && value.weatherMode === 'official'
  const choices = trip.days[value.day].items.flatMap(item => item.place ? places.filter(place => item.place === place.id) : [])
  return <Modal title={t(proposal ? 'compare' : 'replan')} onClose={close}>
    {!proposal && <p className="muted">{t(useOfficial ? 'officialWeatherHelp' : 'demoWeather')}</p>}
    {proposal?.weather && <section className="weather-panel" aria-label={t('forecastDraft')}>
      <div className="weather-header"><Cloud size={21} aria-hidden="true"/><h3>{t('forecastDraft')}</h3><Badge tone="green">{t('officialWeather')}</Badge></div>
      <ForecastReading evidence={proposal.weather}/>
      <ForecastSource evidence={proposal.weather}/>
    </section>}
    {proposal && value.trigger === 'rain' && !proposal.weather && <p className="notice">
      <strong>{t('weatherScenarioLabel')}</strong> · {t('rain')}
    </p>}
    <Alert>{error ? t(error) : ''}</Alert>
    {proposal ? <>
      <ReplanChanges before={trip} after={proposal.trip} map={map}/>
      <div className="compare-grid">{[[trip, 'before'], [proposal.trip, 'after']].map(([entry, label]) => {
        const data = entry as Trip
        const summary = totals(data, map)
        return <div className="compare-panel" key={String(label)}><h3>{t(String(label))}</h3>
          <p>{summary.km.toFixed(1)} km · ≈ {summary.minutes} {t('minute')} · <Money amount={cost(data, map).total}/></p>
          {data.days.map((day, index) => <details key={day.date} open={index === value.day}><summary>{t('day')} {index + 1}</summary>
            <Timeline day={day} prefs={data.prefs} map={map} selected=""/>
          </details>)}
        </div>
      })}</div>
      <Warnings warnings={proposal.warnings}/>
    </> : <div className="form-stack">
      <Select label={t('trigger')} options={triggers} value={value.trigger} onChange={key => setValue({ ...value, trigger: key as ReplanInput['trigger'], weatherMode: 'simulation' })}/>
      {value.trigger === 'rain' && (trip.prefs.catalog === 'verified' || runtime?.production) &&
        <Select label={t('weatherInput')} value={value.weatherMode ?? 'simulation'} options={[[ 'simulation', t('demoMode')], ['official', t('officialWeather')]]}
          onChange={mode => { setCustom(false); setValue({ ...value, weatherMode: mode as ReplanInput['weatherMode'] }) }}/>}
      {useOfficial && !runtime?.forecasts && <Alert>{t('weatherUnavailable')}</Alert>}
      <Select label={t('day')} options={trip.days.map((entry, i) => [String(i), entry.date])} value={String(value.day)}
        onChange={day => setValue({ ...value, day: Number(day), place: null })}/>
      {(value.trigger === 'closure' || value.trigger === 'crowd') && <PlacePicker label={t('place')} choices={choices} value={value.place} change={place => setValue({ ...value, place })}/>}
      {value.trigger === 'delay' && <Field label={t('delayMinutes')}><input type="number" min={5} max={180} value={value.delay} onChange={e => setValue({ ...value, delay: Number(e.target.value) })}/></Field>}
      <Field label={t('now')}><input type="time" value={value.now ?? ''} onChange={e => setValue({ ...value, now: e.target.value || null })}/></Field>
      {!useOfficial && <Check label={t('changePreferences')} checked={custom} onChange={setCustom}/>}
      {custom && <PreferencesFields value={prefs} change={setPrefs} fixedStart/>}
    </div>}
    <div className="form-actions"><button className="button secondary" onClick={close}>{t('cancel')}</button>
      <button className="button primary" disabled={busy} onClick={() => void send()}>{busy && <Load small/>}{t(proposal ? 'apply' : 'compare')}</button></div>
  </Modal>
}
function ReplanChanges({ before, after, map, nextMap = map }: {
  before: Trip; after: Trip; map: Map<string, Place>; nextMap?: Map<string, Place>
}) {
  const { locale, t } = useApp()
  const old = new Map(before.days.flatMap(day => day.items.map(item => [item.id, { ...item, date: day.date }] as const)))
  const next = new Map(after.days.flatMap(day => day.items.map(item => [item.id, { ...item, date: day.date }] as const)))
  const label = (item: Item) => item.place === privateStayId ? t('lodgingCheckIn') : item.place === privatePickupId ? t('rentalPickup')
    : item.place ? placeName(nextMap.get(item.place) ?? map.get(item.place), locale, t('place')) : t(item.kind)
  const changes = [...next.values()].flatMap(item => {
    const previous = old.get(item.id)
    if (!previous) return [{ key: 'changeAdded', item, detail: [item.time, ...item.reasons.map(t)].join(' · ') }]
    if (previous.time !== item.time || previous.date !== item.date) {
      const changedDay = previous.date !== item.date
      return [{ key: 'changeTime', item, detail: (changedDay ? previous.date + ' ' : '') + previous.time
        + ' → ' + (changedDay ? item.date + ' ' : '') + item.time }]
    }
    return []
  })
  for (const item of old.values()) if (!next.has(item.id)) changes.push({ key: 'changeRemoved', item, detail: '' })
  const prev = totals(before, map), curr = totals(after, nextMap)
  const format = (n: number, digits = 0) => new Intl.NumberFormat(locale, { signDisplay: 'exceptZero', maximumFractionDigits: digits }).format(n)
  return <div className="card panel change-summary">
    <h3>{t('changeSummary')}</h3><p className="muted">{format(curr.km - prev.km, 1)} km · {format(curr.minutes - prev.minutes)} {t('minute')} · ₩{format(cost(after, nextMap).total - cost(before, map).total)} · {t('estimated')}</p>
    {changes.length ? <ul>{changes.map(({ key, item, detail }) => <li key={item.id + key}><strong>{t(key)}</strong> {label(item)} {detail && ' · ' + detail}</li>)}</ul>
      : <p>{t('noChanges')}</p>}
  </div>
}
function ShareModal({ trip, close }: { trip: Trip; close: () => void }) {
  const { t, notify } = useApp()
  const [output, setOutput] = useState<{ token: string; expires: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const url = output ? location.origin + location.pathname + '#/share/' + output.token : ''
  async function update(method: 'POST' | 'DELETE') {
    setBusy(true); setError('')
    try {
      const result = await api<{ token: string; expires: string } | null>('/trips/' + trip.id + '/share', method)
      setOutput(result)
      notify(t('success'))
    } catch (error) { setError((error as { code: string }).code) }
    finally { setBusy(false) }
  }
  return <Modal title={t('share')} onClose={close}>
    <p>{t('sharePreview')}</p><p className="muted">{t('confirmShare')}</p><Alert>{error ? t(error) : ''}</Alert>
    <div className="actions"><button className="button primary" disabled={busy} onClick={() => void update('POST')}><Link2 size={17}/>{t('issueShare')}</button>
      <Confirm label={t('revoke')} run={() => void update('DELETE')}>{t('confirmAction')}</Confirm></div>
    {output && <div className="form-stack share-result"><Field label={t('share')}><input readOnly value={url} onFocus={e => e.currentTarget.select()}/></Field>
      <p className="muted">{t('expiry')}: <LocalDate value={output.expires}/></p><div className="actions">
        <button className="button secondary" onClick={() => navigator.clipboard.writeText(url).then(() => notify(t('success'))).catch(() => setError('offline'))}>
          <Copy size={17}/>{t('copyLink')}</button><Link className="text-link" to={'/share/' + output.token}>{t('readOnly')}<Arrow/></Link></div></div>}
  </Modal>
}
function HistoryModal({ trip, close, apply }: { trip: Trip; close: () => void; apply: (trip: Trip) => void }) {
  const { t } = useApp()
  const [error, setError] = useState('')
  const history = useRemote<{ version: number; updated: string }[]>('/trips/' + trip.id + '/revisions')
  return <Modal title={t('revision')} onClose={close}><Alert>{error ? t(error) : ''}</Alert><RemoteBlock remote={history}>{data =>
    data.length ? data.map(entry => <div className="history-row" key={entry.version}><span>v{entry.version} · <LocalDate value={entry.updated}/></span>
      <Confirm label={t('restore')} run={async () => {
        try { apply(await api<Trip>('/trips/' + trip.id + '/restore', 'POST', { version: entry.version, revision: trip.revision })) }
        catch (error) { setError((error as { code: string }).code) }
      }}>{t('confirmAction')}</Confirm></div>) : <Empty>{t('noResults')}</Empty>
  }</RemoteBlock></Modal>
}

export function SharedTrip() {
  const { token } = useParams()
  const { t, requireUser } = useApp()
  const data = useRemote<{ snapshot: Snapshot; expires: string }>('/share/' + token)
  const nav = useNavigate()
  const [error, setError] = useState('')
  const [key] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  return <div className="shell page"><RemoteBlock remote={data}>{entry => <>
    <PageHead title={t('share')} eyebrow={<Badge tone="green">{t('readOnly')}</Badge>} actions={<button className="button primary" disabled={busy} onClick={async () => {
      if (!requireUser()) return
      setBusy(true)
      try {
        const trip = await api<Trip>('/share/' + token + '/import', 'POST', { key })
        nav('/trips/' + trip.id)
      } catch (error) { setError((error as { code: string }).code) }
      finally { setBusy(false) }
    }}><Bookmark size={17}/>{t('copyTrip')}</button>}>{t('expiry')} · <LocalDate value={entry.expires}/></PageHead>
    <Alert>{error ? t(error) : ''}</Alert>
    <p>{t('importedDate')}</p><PublicItinerary snapshot={entry.snapshot}/>
  </>}</RemoteBlock></div>
}

import { anchorPlace, dayAnchors, privateAnchor, privateArrivalId, privateDepartureId, privatePickupId, privateStayId } from '../domain/anchors'
import { useEffect, useEffectEvent, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, CalendarDays, Clock3, Coffee, ExternalLink, Map as MapIcon, MapPin, Pencil, Route, Trash2, Utensils } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { MouseEvent, ReactNode } from 'react'
import { useApp } from '../app/state'
import { asMinutes, minutes, type Day, type Item, type Place, type Preferences, type RoadLeg, type Snapshot, type Trip } from '../domain/model'
import { byPlace, cost, findPlace, leg, route, summarizeLegs, windowsFor } from '../domain/planning'
import { Badge, Empty, Field, IconButton, LocalDate, Money, Select, placeName } from './common'
import { TravelMap } from './TravelMap'
import { BusEstimate, BusLeg, jejuTimetable, useBusKey, type BusArrivalLookup } from './BusLeg'
import { api } from '../app/api'

export function DayTabs({ count, day, setDay }: { count: number; day: number; setDay: (day: number) => void }) {
  const { t, locale } = useApp()
  return <div className="day-tabs" role="group" aria-label={t('timeline')}>{Array.from({ length: count }, (_, index) =>
    <button type="button" key={index} aria-pressed={day === index} onClick={() => setDay(index)}>
      {locale === 'en' ? 'Day ' + (index + 1) : (index + 1) + t('day')}
    </button>)}</div>
}
export function useRoadRoute(day: Day, prefs: Preferences, enabled: boolean, onReady?: (legs: RoadLeg[]) => void) {
  const ready = useEffectEvent((date: string, legs: RoadLeg[]) => { if (day.date === date) onReady?.(legs) })
  const { places } = useApp()
  const map = byPlace(places)
  const keyForDay = (value: Day) => {
    if (!enabled || prefs.mode !== 'car') return ''
    const anchors = dayAnchors(value.date, prefs)
    const stops = [anchors.from, ...value.items.filter(item => item.visit !== 'skipped').map(item => item.place), anchors.to]
      .filter((id): id is string => Boolean(id) && !privateAnchor(id!))
      .filter((id, index, selected) => id !== selected[index - 1])
    return stops.length >= 2 && stops.length <= 12 && stops.every(id => anchorPlace(map, id)?.state === 'verified') ? stops.join(':') : ''
  }
  const key = keyForDay(day)
  const date = day.date
  const [result, setResult] = useState<{ key: string; date: string; legs: RoadLeg[]; failed: boolean }>()
  const [checkedByDate, setCheckedByDate] = useState<Record<string, { key: string; legs: RoadLeg[] }>>({})
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const timeout = setTimeout(() => {
      api<RoadLeg[]>('/routes/day', 'POST', { stops: key.split(':') }, AbortSignal.any([controller.signal, AbortSignal.timeout(13000)]))
        .then(legs => {
          if (controller.signal.aborted) return
          const checked = legs.filter(leg => (leg.state === 'live' || leg.state === 'cached') && leg.minutes !== null && leg.km !== null)
          setResult({ key, date, legs, failed: checked.length === 0 })
          if (!checked.length) return
          const timings = checked.map(({ from, to, km, minutes, source, at }): RoadLeg => ({ from, to, km, minutes, source, at, state: 'cached' }))
          setCheckedByDate(previous => ({ ...previous, [date]: { key, legs: timings } }))
          ready(date, legs)
        })
        .catch(() => { if (!controller.signal.aborted) setResult({ key, date, legs: [], failed: true }) })
    }, 360)
    return () => { clearTimeout(timeout); controller.abort() }
  }, [key, date])
  const current = result?.key === key && result.date === date ? result : undefined
  const checked = checkedByDate[date]?.key === key ? checkedByDate[date] : undefined
  const legs = current && !current.failed ? current.legs : checked?.legs ?? []
  const legsForDay = (value: Day) => {
    if (value.date === date) return legs
    const saved = checkedByDate[value.date]
    return saved && saved.key === keyForDay(value) ? saved.legs : []
  }
  return { legs, legsForDay, loading: Boolean(key && !current && !checked), failed: Boolean(current?.failed && !checked) }
}
type Travel = ReturnType<typeof summarizeLegs>
export function TravelNote({ travel }: { travel: Travel }) {
  const { t } = useApp()
  return <span>{t(travel.kind)}{travel.partial && ' · ' + t('travelPartialTotal')}</span>
}
export function CostPanel({ trip, travel, map }: { trip: Trip; travel: Travel; map: Map<string, Place> }) {
  const { t } = useApp()
  const money = cost(trip, map)
  return <div className="card cost-panel">
    <div><p>{t('tripCost')} · {t(money.unknown ? 'partial' : 'estimated')}</p><strong><Money amount={money.total}/></strong><small>{t('person')} <Money amount={money.perPerson}/>{money.unknown > 0 && ' · ' + t('missingCost') + ' ' + money.unknown}</small></div>
    <div className="day-travel-total"><p>{t('selectedDayTravel')}</p>
      <strong>{travel.km === null ? '—' : travel.km.toFixed(1) + ' km'}</strong>
      <small>{travel.minutes === null ? '—' : travel.minutes + ' ' + t('minute')}</small>
      <small className="travel-note"><TravelNote travel={travel}/></small>
    </div>
    <details>
      <summary>{t('assumptions')}</summary>
      <div><p>{t('partial')} · {t('missingCost')} {money.unknown}</p>
        <dl className="facts small-facts">{Object.entries(money.passing).map(([key, amount]) =>
          <div key={key}><dt>{t(key)}</dt><dd>{trip.prefs.include.includes(key as Preferences['include'][number]) ? <Money amount={amount}/> : '—'}</dd></div>)}</dl>
        {trip.prefs.include.includes('admission') && <p>{t('admissionEstimate')}</p>}
        <p>{t('costAssumptions')}</p></div>
    </details>
    <details><summary>{t('travelAssumptions')}</summary><p>{t('legAssumptions')}</p></details>
  </div>
}
function VisitTime({ start, duration }: { start: string; duration: number }) {
  const { t } = useApp()
  const end = asMinutes(start) + duration
  return <>{start}–{end >= 1440 && t('nextDay') + ' '}{minutes(end % 1440)}</>
}

function JejuBusLinks() {
  const { t } = useApp()
  const key = useBusKey()
  return <div className="bus-links">
    <div className="actions">
      <a className="text-link" href="https://bus.jeju.go.kr/" target="_blank" rel="noreferrer"><ExternalLink size={15} aria-hidden="true"/>{t('jejuBusRoute')}</a>
      <a className="text-link" href={jejuTimetable} target="_blank" rel="noreferrer"><ExternalLink size={15} aria-hidden="true"/>{t('jejuBusTimetable')}</a>
    </div>
    <p className="muted">{t(key ? 'jejuBusLookupHelp' : 'jejuBusHelp')}</p>
  </div>
}

export function anchorLabel(map: Map<string, Place>, id: string | null, prefs: Preferences, locale: keyof Place['names'], fallback = '—') {
  return placeName(anchorPlace(map, id), locale,
    (id === privateStayId ? prefs.lodging?.query : id === privateArrivalId ? prefs.returnPoint?.query : id === privateDepartureId ? prefs.departurePoint?.query : id === privatePickupId ? prefs.pickupPoint?.query : undefined) ?? fallback)
}
export function Timeline({ day, prefs, map, selected, select, editing, change, move, remove, dayCount, dayIndex, onMoveDay, roads, busArrival, emptyAction, onOpenPlace, chooseRestaurant }: {
  day: Day; prefs: Preferences; map: Map<string, Place>; selected: string; select?: (id: string) => void;
  roads?: RoadLeg[]; busArrival?: BusArrivalLookup; editing?: boolean; change?: (id: string, patch: Partial<Item>) => void; move?: (id: string, direction: number) => void;
  onOpenPlace?: (event: MouseEvent<HTMLAnchorElement>) => void;
  chooseRestaurant?: (id: string) => void;
  emptyAction?: ReactNode; remove?: (id: string) => void; dayCount?: number; dayIndex?: number; onMoveDay?: (id: string, to: number) => void;
}) {
  const { t, locale } = useApp()
  const [open, setOpen] = useState<string | null>(null)
  const [copyStatus, setCopyStatus] = useState('')
  const segments = route(day, map, prefs, roads)
  const anchors = dayAnchors(day.date, prefs)
  const label = (id: string | null) => anchorLabel(map, id, prefs, locale)
  const transit = prefs.mode === 'transit'
  const outbound = new Map<string, (typeof segments)[number]>()
  let previous = ''
  for (const item of day.items) {
    if (item.visit === 'skipped' || !item.place) continue
    const incoming = segments.find(segment => segment.item === item.id)
    if (incoming) outbound.set(previous, incoming)
    previous = item.id
  }
  const arrival = segments.find(segment => !segment.item)
  if (arrival) outbound.set(previous, arrival)
  function showLeg(segment: (typeof segments)[number] | undefined) {
    if (!segment || segment.from === segment.to) return null
    return <div className={'leg' + (transit ? ' bus-segment' : '')}>
      <strong><Route size={13} aria-hidden="true"/>{t('nextStop')} · {label(segment.to)}</strong>
      {transit ? <BusLeg key={day.date + ':' + segment.from + ':' + segment.to} arrival={!segment.item ? busArrival : undefined} from={privateAnchor(segment.from) ? undefined : anchorPlace(map, segment.from)} to={privateAnchor(segment.to) ? undefined : anchorPlace(map, segment.to)} minutes={segment.minutes} km={segment.km}/>
        : <span>{segment.km === null ? '—' : segment.km.toFixed(1) + ' km' + (segment.state === 'unknown' ? ' (' + t('estimated') + ')' : '')} · {segment.minutes === null ? '—' : segment.minutes + ' ' + t('minute')}
          {' · '}{t(segment.state === 'cached' ? 'roadCached' : segment.state === 'live' ? 'roadLive' : segment.state === 'unknown' ? 'unknown' : 'estimated')}
          {segment.source && <> · <a className="text-link" href={segment.source} target="_blank" rel="noreferrer" title={segment.at ?? undefined}>{t('sources')}</a></>}</span>}
      {transit && segment.from && <button type="button" className="text-button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(label(segment.from) + ' → ' + label(segment.to))
          setCopyStatus(t('busStopsCopied') + ' · ' + label(segment.to))
        } catch { setCopyStatus(t('busStopsCopyFailed')) }
      }}>{t('copyBusStops')}</button>}
    </div>
  }
  let n = 0
  return <>
    {!day.items.length && <Empty action={emptyAction}>{t('emptyDay')}</Empty>}
    {!!(day.items.length || (prefs.dailyAnchors && (anchors.from || anchors.to))) && <ol className="timeline"><li className="timeline-edge"><MapPin size={17}/>{t('from')} · {label(anchors.from)}{anchors.from && privateAnchor(anchors.from) && <small>{anchorPlace(map, anchors.from)?.address}</small>}{showLeg(outbound.get(''))}</li>
    {day.items.map((item, index) => {
      const place = findPlace(map, item.place)
      const activity = item.place === privatePickupId ? 'rentalPickup' : item.place === privateStayId ? 'lodgingCheckIn' : null
      const location = item.place ? label(item.place) : ''
      const name = activity ? t(activity) : item.kind === 'place' ? placeName(place, locale, t('unknown')) : t(item.kind)
      if (item.kind === 'place') n++
      const number = item.kind === 'place' ? n : item.kind === 'meal' ? <Utensils size={15}/> : <Coffee size={15}/>
      return <li className={'timeline-item' + (selected === item.id ? ' selected' : '')} key={item.id} id={'stop-' + item.id}>
        <div className="timeline-node">{select
          ? <button type="button" className="stop-number" aria-label={name} aria-pressed={selected === item.id} onClick={() => select(item.id)}>{number}</button>
          : <span className="stop-number" aria-hidden="true">{number}</span>}
          <div className="stop-content">
            <p className="stop-time"><Clock3 size={14}/><VisitTime start={item.time} duration={item.duration}/>{item.locked && <Badge>{t('locked')}</Badge>}</p>
            <div className="stop-place">
              <h3>{place && !activity ? <Link to={'/places/' + place.id} onClick={onOpenPlace}>{name}</Link> : name}</h3>
              {place && !activity && !windowsFor(place, day.date) && <Badge tone="amber">{t('hoursUnknown')}</Badge>}
            </div>
            {activity ? <p className="muted">{location}{place?.address && place.address !== location && ' · ' + place.address}
              {' · '}{t('activityTimeEstimate')}</p> : place ? <p className="muted">{t(place.region)} · {t(place.state)}</p>
              : item.kind !== 'place' && <p className="muted">{t(item.kind === 'meal' ? 'mealUnassigned' : 'restUnassigned')}</p>}
            {chooseRestaurant && item.kind === 'meal' && item.visit === 'pending' && !item.locked &&
              <button type="button" className="text-button" onClick={() => chooseRestaurant(item.id)}>{t('findRestaurant')}</button>}
            {item.visit !== 'pending' && <Badge tone="green">{t(item.visit)}</Badge>}
            {item.reasons.length > 0 && <details className="stop-why"><summary>{t('reason')}</summary>
              <p>{item.reasons.map(t).join(' · ')}</p>
              {item.evidence && <p className="muted">{item.evidence.version} · {(item.evidence.score * 100).toFixed(1)}%
                {item.evidence.reviews && ' · ' + t('sample') + ' ' + item.evidence.reviews}</p>}
              {item.evidence?.official && <a className="text-link" href={item.evidence.official.source} target="_blank" rel="noreferrer">
                {t('siteAdmissions')} · {item.evidence.official.year} · {item.evidence.official.visits.toLocaleString(locale)} {t('people')} · {item.evidence.official.observed}</a>}</details>}
          </div>
          {editing && <div className="stop-edit-controls">
            <IconButton label={t('up')} onClick={() => move?.(item.id, -1)} disabled={index === 0 || item.locked || day.items[index - 1]?.locked}><ArrowUp size={17}/></IconButton>
            <IconButton label={t('down')} onClick={() => move?.(item.id, 1)} disabled={index === day.items.length - 1 || item.locked || day.items[index + 1]?.locked}><ArrowDown size={17}/></IconButton>
            <IconButton label={t('edit') + ' · ' + name} pressed={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}><Pencil size={16}/></IconButton>
            <IconButton label={t('remove') + ' · ' + name} disabled={item.locked} onClick={() => remove?.(item.id)}><Trash2 size={16}/></IconButton>
          </div>}
        </div>
        {editing && open === item.id && <div className="form-grid stop-form">
          <Field label={t('time')}><input type="time" max={item.place === privateStayId ? "23:39" : undefined} value={item.time} onChange={e => { if (e.target.value) change?.(item.id, { time: e.target.value }) }}/></Field>
          <Field label={t('duration')}><input type="number" min={5} max={480} value={item.duration} onChange={e => change?.(item.id, { duration: Number(e.target.value) })}/></Field>
          <Select label={t('visit')} value={item.visit} options={item.place === privatePickupId ? ['pending', 'done'] : ['pending', 'done', 'skipped']} onChange={key => change?.(item.id, { visit: key as Item['visit'] })}/>
          <Field label={t('actual')}><input type="number" min={1} max={1440} value={item.actual ?? ''} onChange={e => change?.(item.id, { actual: e.target.value ? Number(e.target.value) : null })}/></Field>
          {!activity && dayCount && dayCount > 1 && <Select label={t('moveDay')} value={String(dayIndex ?? 0)}
            options={Array.from({ length: dayCount }, (_, i) => [String(i), t('day') + ' ' + (i + 1)] as [string, string])} onChange={value => onMoveDay?.(item.id, Number(value))}/>}
          {!activity && <button className="button secondary" onClick={() => change?.(item.id, { locked: !item.locked })}>{t(item.locked ? 'unlock' : 'locked')}</button>}
          <Field className="full" label={t('note')}><textarea maxLength={500} value={item.note} onChange={e => change?.(item.id, { note: e.target.value })}/></Field>
        </div>}
        {showLeg(outbound.get(item.id))}
      </li>
    })}
    <li className="timeline-edge"><MapPin size={17}/>{t('to')} · {label(anchors.to)}{anchors.to && privateAnchor(anchors.to) && <small>{anchorPlace(map, anchors.to)?.address}</small>}{prefs.dailyAnchors && day.date === prefs.end && prefs.arrivalBy && <small>{t('arrivalBy')} · {prefs.arrivalBy}</small>}</li>
  </ol>}{transit && <><JejuBusLinks/><p className="muted" role="status">{copyStatus}</p></>}</>
}

export function DayMap({ day, prefs, selected, select, roads, map }: {
  day: Day; prefs: Preferences; selected: string; select: (id: string) => void; roads?: RoadLeg[]; map: Map<string, Place>
}) {
  const anchors = dayAnchors(day.date, prefs)
  const start = anchorPlace(map, anchors.from)
  const end = anchorPlace(map, anchors.to)
  let number = 0
  const stops = day.items.flatMap(item => {
    const place = findPlace(map, item.place)
    const position = item.place ? ++number : number
    return place && item.visit !== 'skipped' ? [{ id: item.id, place, number: position }] : []
  })
  const showAnchors = prefs.dailyAnchors || stops.length > 0
  const points = [...(start && showAnchors && start.id !== stops[0]?.place.id ? [{ id: 'start', place: start }] : []), ...stops,
    ...(end && showAnchors ? [{ id: 'end', place: end }] : [])]
  const segments = route(day, map, prefs, roads)
  const needsKakao = [start, end].some(place => place && privateAnchor(place.id) && place.state === 'verified')
  return <TravelMap points={points} selected={selected} pick={select} connect kakaoOnly={needsKakao}
    roads={segments.filter(segment => segment.from !== segment.to)}/>
}

export function PublicItinerary({ snapshot }: { snapshot: Snapshot }) {
  const { places, locale, t } = useApp()
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState('')
  const [mobileView, setMobileView] = useState('list')
  const day = snapshot.days[index] ?? []
  const map = byPlace(places)
  const transit = snapshot.mode === 'transit'
  const travel = new Map<number, { from: Place; to: Place; minutes: number | null }>()
  let order = 0
  let previous: { place: Place; index: number } | undefined
  const points = day.flatMap((item, i) => {
    if (!item.place) return []
    const place = findPlace(map, item.place)
    if (place && previous && place.id !== previous.place.id) travel.set(previous.index, { from: previous.place, to: place, minutes: leg(previous.place, place, snapshot.mode).minutes })
    previous = place ? { place, index: i } : undefined
    return place ? [{ id: String(i), place, number: ++order }] : []
  })
  return <>
    <div className="results-bar"><DayTabs count={snapshot.days.length} day={index} setDay={value => { setIndex(value); setSelected('') }}/></div>
    <div className="segmented mobile-map-switch">
      <button aria-pressed={mobileView === 'list'} onClick={() => setMobileView('list')}>{t('list')}</button>
      <button aria-pressed={mobileView === 'map'} onClick={() => setMobileView('map')}><MapIcon size={17}/>{t('map')}</button>
    </div>
    <div className={'map-layout editor-layout mobile-' + mobileView}>
      <section className="card panel timeline-panel"><h2>{t('timeline')}</h2>
        {day.length ? <ol className="snapshot-list">{day.map((item, i) => {
          const segment = travel.get(i)
          const name = item.place ? placeName(map.get(item.place), locale, t('place')) : t(item.kind)
          return <li className={String(i) === selected ? 'selected' : ''} key={i}>
            <button className="stop-number" aria-label={name} aria-pressed={String(i) === selected} onClick={() => setSelected(String(i))}>{i + 1}</button>
            <div><small><VisitTime start={item.time} duration={item.duration}/></small><strong>{item.place
              ? <Link to={'/places/' + item.place}>{name}</Link> : name}</strong>
              {segment && <div className="shared-leg"><small>{t('nextStop')} · {placeName(segment.to, locale)}</small>
                {transit ? <BusLeg key={segment.from.id + ':' + segment.to.id} {...segment}/> : <BusEstimate minutes={segment.minutes}/>}
              </div>}</div>
          </li>
        })}</ol> : <Empty>{t('emptyDay')}</Empty>}
        {transit && <JejuBusLinks/>}
      </section>
      <aside className="editor-map"><TravelMap points={points} selected={selected} pick={setSelected} connect/></aside>
    </div>
  </>
}

export function TripSummary({ trip, id }: { trip: Trip; id?: string }) {
  const { locale, places, t } = useApp()
  const map = byPlace(places)
  const names = [...new Set(trip.days.flatMap(day => day.items.flatMap(item => {
    if (!item.place || item.visit === 'skipped' || privateAnchor(item.place) || item.place === trip.prefs.stay) return []
    const place = map.get(item.place)
    return place ? [placeName(place, locale)] : []
  })))].slice(0, 2)
  const changed = new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(trip.updated))
  return <small className="muted trip-card-summary" id={id}>
    <span><LocalDate value={trip.prefs.start}/>{trip.prefs.end !== trip.prefs.start && <> – <LocalDate value={trip.prefs.end}/></>} · {t(trip.prefs.mode)}</span>
    {!!names.length && <span>{names.join(' · ')}</span>}
    <span>{t('tripEditedAt')} <time dateTime={trip.updated}>{changed}</time></span>
  </small>
}

export function TripCard({ trip, actions }: { trip: Trip; actions: ReactNode }) {
  const { t, places } = useApp()
  const map = byPlace(places)
  const regions = new Set(trip.days.flatMap(day => day.items.flatMap(item => {
    const place = findPlace(map, item.place)
    return place ? [t(place.region)] : []
  })))
  return <article className="card trip-card"><Link className="trip-card-details" to={'/trips/' + trip.id}><div className="card-meta"><Badge tone="green">{t(trip.status)}</Badge>
    <span>{t(trip.origin === 'manual' ? 'manual' : trip.origin)}</span></div>
    <h3>{trip.title}</h3><p><CalendarDays size={15}/> <LocalDate value={trip.prefs.start}/> — <LocalDate value={trip.prefs.end}/></p>
    {!!regions.size && <p><MapPin size={15}/> {[...regions].join(' · ')}</p>}
    <div className="card-meta"><span>{t('tripEditedAt')} <LocalDate value={trip.updated}/></span><ArrowRight size={19}/></div></Link>
    <div className="actions">{actions}</div>
  </article>
}

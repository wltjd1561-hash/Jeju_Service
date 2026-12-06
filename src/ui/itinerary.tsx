import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, CalendarDays, Clock3, Coffee, ExternalLink, MapPin, Pencil, Route, Trash2, Utensils } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useApp } from '../app/state'
import { asMinutes, type Day, type Item, type Place, type Preferences, type RoadLeg, type Snapshot, type Trip } from '../domain/model'
import { byPlace, cost, findPlace, leg, route, totals, windowsFor } from '../domain/planning'
import { Badge, Empty, Field, IconButton, LocalDate, Money, Select, placeName } from './common'
import { TravelMap } from './TravelMap'
import { BusEstimate, BusLeg, jejuTimetable, useBusKey } from './BusLeg'
import { api } from '../app/api'

export function DayTabs({ count, day, setDay }: { count: number; day: number; setDay: (day: number) => void }) {
  const { t, locale } = useApp()
  return <div className="day-tabs" role="group" aria-label={t('timeline')}>{Array.from({ length: count }, (_, index) =>
    <button type="button" key={index} aria-pressed={day === index} onClick={() => setDay(index)}>
      {locale === 'en' ? 'Day ' + (index + 1) : (index + 1) + t('day')}
    </button>)}</div>
}
export function useRoadRoute(day: Day, prefs: Preferences, enabled: boolean) {
  const { places } = useApp()
  const selected = [prefs.from ?? prefs.stay, ...day.items.filter(item => item.visit !== 'skipped').map(item => item.place),
    prefs.to ?? prefs.stay].filter((id): id is string => Boolean(id))
  const sameCatalog = selected.every(id => places.some(place => place.id === id && place.state === 'verified'))
  const key = enabled && prefs.mode === 'car' && sameCatalog && selected.length > 1 && selected.length <= 12 ? selected.join(':') : ''
  const [result, setResult] = useState<{ key: string; legs: RoadLeg[]; failed: boolean }>()
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const timeout = setTimeout(() => {
      api<RoadLeg[]>('/routes/day', 'POST', { stops: key.split(':') }, AbortSignal.any([controller.signal, AbortSignal.timeout(13000)]))
        .then(legs => { if (!controller.signal.aborted) setResult({ key, legs, failed: !legs.some(leg => leg.state === 'live' || leg.state === 'cached') }) })
        .catch(() => { if (!controller.signal.aborted) setResult({ key, legs: [], failed: true }) })
    }, 360)
    return () => { clearTimeout(timeout); controller.abort() }
  }, [key])
  return { legs: result?.key === key ? result.legs : [], loading: Boolean(key && result?.key !== key), failed: result?.key === key && result.failed }
}
export function CostPanel({ trip, roads }: { trip: Trip; roads?: RoadLeg[] }) {
  const { t, places } = useApp()
  const map = byPlace(places)
  const money = cost(trip, map, roads)
  const travel = totals(trip, map, roads)
  return <div className="card cost-panel">
    <div><p>{t(money.unknown ? 'partial' : 'cost')} · {t('estimated')}</p><strong><Money amount={money.total}/></strong><small>{t('person')} <Money amount={money.perPerson}/>{money.unknown > 0 && ' · ' + t('missingCost') + ' ' + money.unknown}</small></div>
    <div><p>{t('travel')}{roads?.some(road => road.state === 'live') && ' · ' + t('roadPartial')}</p><strong>{travel.km.toFixed(1)} km</strong><small>{trip.prefs.mode === 'transit' ? <BusEstimate minutes={travel.minutes}/> : <>≈ {travel.minutes} {t('minute')}</>}{travel.unknown > 0 && ' · ' + t('unknown')}</small></div>
    <details>
      <summary>{t('assumptions')}</summary>
      <div><p>{t('partial')} · {t('missingCost')} {money.unknown}</p>
        <dl className="facts small-facts">{Object.entries(money.passing).map(([key, amount]) =>
          <div key={key}><dt>{t(key)}</dt><dd>{trip.prefs.include.includes(key as Preferences['include'][number]) ? <Money amount={amount}/> : '—'}</dd></div>)}</dl>
        <p>{t('costAssumptions')}</p><p>{t('legAssumptions')}</p></div>
    </details>
  </div>
}
function span(start: string, duration: number) {
  const end = asMinutes(start) + duration
  return start + '–' + String(Math.floor(end / 60)).padStart(2, '0') + ':' + String(end % 60).padStart(2, '0')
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

export function Timeline({ day, prefs, map, selected, select, editing, change, move, remove, dayCount, dayIndex, onMoveDay, roads }: {
  day: Day; prefs: Preferences; map: Map<string, Place>; selected: string; select?: (id: string) => void;
  roads?: RoadLeg[]; editing?: boolean; change?: (id: string, patch: Partial<Item>) => void; move?: (id: string, direction: number) => void;
  remove?: (id: string) => void; dayCount?: number; dayIndex?: number; onMoveDay?: (id: string, to: number) => void;
}) {
  const { t, locale } = useApp()
  const [open, setOpen] = useState<string | null>(null)
  const segments = route(day, map, prefs, roads)
  const transit = prefs.mode === 'transit'
  const arrival = segments.find(segment => !segment.item)
  let n = 0
  return <>{transit && <JejuBusLinks/>}
    {!day.items.length ? <Empty>{t('emptyDay')}</Empty> : <ol className="timeline"><li className="timeline-edge"><MapPin size={17}/>{t('from')} · {placeName(findPlace(map, prefs.from ?? prefs.stay), locale, '—')}</li>
    {day.items.map((item, index) => {
      const place = findPlace(map, item.place)
      const name = item.kind === 'place' ? placeName(place, locale, t('unknown')) : t(item.kind)
      if (item.kind === 'place') n++
      const segment = segments.find(segment => segment.item === item.id)
      const number = item.kind === 'place' ? n : item.kind === 'meal' ? <Utensils size={15}/> : <Coffee size={15}/>
      return <li className={'timeline-item' + (selected === item.id ? ' selected' : '')} key={item.id} id={'stop-' + item.id}>
        {segment && (transit ? <div className="leg bus-segment">
          <BusLeg key={segment.from + ':' + segment.to} from={map.get(segment.from)} to={map.get(segment.to)} minutes={segment.minutes} km={segment.km}/>
        </div> : <div className="leg"><Route size={13}/>{segment.km?.toFixed(1)} km · {segment.minutes === null ? t('unknown') : (segment.state === 'estimated' ? '≈ ' : '') + segment.minutes + ' ' + t('minute')}{segment.at && <a className="text-link" href={segment.source} target="_blank" rel="noreferrer" title={segment.at}>{t('roadLive')}</a>}</div>)}
        <div className="timeline-node">{select
          ? <button type="button" className="stop-number" aria-label={name} aria-pressed={selected === item.id} onClick={() => select(item.id)}>{number}</button>
          : <span className="stop-number" aria-hidden="true">{number}</span>}
          <div className="stop-content">
            <p className="stop-time"><Clock3 size={14}/>{span(item.time, item.duration)}{item.locked && <Badge>{t('locked')}</Badge>}</p>
            <div className="stop-place">
              <h3>{place ? <Link to={'/places/' + place.id}>{name}</Link> : name}</h3>
              {place && !windowsFor(place, day.date) && <Badge tone="amber">{t('hoursUnknown')}</Badge>}
            </div>
            {place && <p className="muted">{t(place.region)} · {t(place.state)}</p>}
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
          <Field label={t('time')}><input type="time" value={item.time} onChange={e => { if (e.target.value) change?.(item.id, { time: e.target.value }) }}/></Field>
          <Field label={t('duration')}><input type="number" min={5} max={480} value={item.duration} onChange={e => change?.(item.id, { duration: Number(e.target.value) })}/></Field>
          <Select label={t('visit')} value={item.visit} options={['pending', 'done', 'skipped']} onChange={key => change?.(item.id, { visit: key as Item['visit'] })}/>
          <Field label={t('actual')}><input type="number" min={1} max={1440} value={item.actual ?? ''} onChange={e => change?.(item.id, { actual: e.target.value ? Number(e.target.value) : null })}/></Field>
          {dayCount && dayCount > 1 && <Select label={t('moveDay')} value={String(dayIndex ?? 0)}
            options={Array.from({ length: dayCount }, (_, i) => [String(i), t('day') + ' ' + (i + 1)] as [string, string])} onChange={value => onMoveDay?.(item.id, Number(value))}/>}
          <button className="button secondary" onClick={() => change?.(item.id, { locked: !item.locked })}>{t(item.locked ? 'unlock' : 'locked')}</button>
          <Field className="full" label={t('note')}><textarea maxLength={500} value={item.note} onChange={e => change?.(item.id, { note: e.target.value })}/></Field>
        </div>}
      </li>
    })}
    <li className="timeline-edge"><MapPin size={17}/>{t('to')} · {placeName(findPlace(map, prefs.to ?? prefs.stay), locale, '—')}
      {arrival && (transit ? <div className="leg bus-segment">
        <BusLeg key={arrival.from + ':' + arrival.to} from={map.get(arrival.from)} to={map.get(arrival.to)} minutes={arrival.minutes} km={arrival.km}/>
      </div> : <span className="muted"> · {arrival.km?.toFixed(1)} km</span>)}</li>
  </ol>}</>
}

export function DayMap({ day, prefs, selected, select, roads }: { day: Day; prefs: Preferences; selected: string; select: (id: string) => void; roads?: RoadLeg[] }) {
  const { places } = useApp()
  const points = useMemo(() => {
    const map = byPlace(places)
    let number = 0
    const start = findPlace(map, prefs.from ?? prefs.stay)
    const end = findPlace(map, prefs.to ?? prefs.stay)
    const stops = day.items.flatMap(item => {
      const place = findPlace(map, item.place)
      const position = item.place ? ++number : number
      return place && item.visit !== 'skipped' ? [{ id: item.id, place, number: position }] : []
    })
    return [...(start && stops.length ? [{ id: 'start', place: start }] : []), ...stops,
      ...(end && stops.length ? [{ id: 'end', place: end }] : [])]
  }, [places, day, prefs.from, prefs.to, prefs.stay])
  return <TravelMap points={points} selected={selected} pick={select} connect roads={roads}/>
}

export function PublicItinerary({ snapshot }: { snapshot: Snapshot }) {
  const { places, locale, t } = useApp()
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState('')
  const day = snapshot.days[index] ?? []
  const map = byPlace(places)
  const transit = snapshot.mode === 'transit'
  const transitLegs = new Map<number, { from: Place; to: Place; minutes: number | null }>()
  let order = 0
  let previous: Place | undefined
  const points = day.flatMap((item, i) => {
    if (!item.place) return []
    const place = findPlace(map, item.place)
    if (transit && previous && place) transitLegs.set(i, { from: previous, to: place, minutes: leg(previous, place, 'transit').minutes })
    previous = place
    return place ? [{ id: String(i), place, number: ++order }] : []
  })
  return <>
    <DayTabs count={snapshot.days.length} day={index} setDay={value => { setIndex(value); setSelected('') }}/>
    <div className="map-layout">
      <section className="card panel"><h2>{t('timeline')}</h2>
        {transit && <JejuBusLinks/>}
        {day.length ? <ol className="snapshot-list">{day.map((item, i) => {
          const segment = transitLegs.get(i)
          return <li className={String(i) === selected ? 'selected' : ''} key={i}>
            <button className="stop-number" aria-label={String(i + 1)} onClick={() => setSelected(String(i))}>{i + 1}</button>
            <div><small>{span(item.time, item.duration)}</small><strong>{item.place
              ? <Link to={'/places/' + item.place}>{placeName(map.get(item.place), locale, t('place'))}</Link> : t(item.kind)}</strong>
              {segment && <BusLeg key={segment.from.id + ':' + segment.to.id} {...segment}/>}</div>
          </li>
        })}</ol> : <Empty>{t('emptyDay')}</Empty>}
      </section>
      <TravelMap points={points} selected={selected} pick={setSelected} connect/>
    </div>
  </>
}

export function TripCard({ trip }: { trip: Trip }) {
  const { t, places } = useApp()
  const map = byPlace(places)
  const regions = new Set(trip.days.flatMap(day => day.items.flatMap(item => {
    const place = findPlace(map, item.place)
    return place ? [t(place.region)] : []
  })))
  return <Link className="card trip-card" to={'/trips/' + trip.id}><div className="card-meta"><Badge tone="green">{t(trip.status)}</Badge>
    <span>{t(trip.origin === 'manual' ? 'manual' : trip.origin)}</span></div>
    <h3>{trip.title}</h3><p><CalendarDays size={15}/> <LocalDate value={trip.prefs.start}/> — <LocalDate value={trip.prefs.end}/></p>
    {!!regions.size && <p><MapPin size={15}/> {[...regions].join(' · ')}</p>}
    <div className="card-meta"><span>{t('updated')} <LocalDate value={trip.updated}/></span><ArrowRight size={19}/></div></Link>
}

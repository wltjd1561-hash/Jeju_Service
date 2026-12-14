import { useEffect, useState } from 'react'
import { ChevronLeft, ExternalLink, List, Locate, Map, MapPin, Plus, SlidersHorizontal } from 'lucide-react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useRemote, type Results } from '../app/api'
import { useApp } from '../app/state'
import { catalogFacilityKeys, localDate, regions, themes, type Place } from '../domain/model'
import { Alert, Badge, Empty, Favorite, Load, LocalDate, Money, PageHead, Pagination, PlaceCard, PlaceImage, RemoteBlock, SearchBox, Select, placeName } from '../ui/common'
import { TravelMap, type MapBounds } from '../ui/TravelMap'
import type { TourApiFeeCheck } from '../domain/tourapi-fees'
import { visitJejuContentId, type VisitJejuResult } from '../domain/visit-jeju'
import { AddPlaceToTrip } from './add-place-to-trip'

type ExploreReturn = { path: string; position?: { lat: number; lng: number } | null }
const boundsFrom = (value: string | null): MapBounds | null => {
  const values = value?.split(',').map(Number)
  if (!values || values.length !== 4 || !values.every(Number.isFinite)) return null
  const [left, bottom, right, top] = values
  return left >= -180 && right <= 180 && bottom >= -90 && top <= 90 && left < right && bottom < top
    ? [left, bottom, right, top] : null
}

export default function Explore() {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [composing, setComposing] = useState(false)
  const selected = params.get('pin') ?? ''
  const [locationError, setLocationError] = useState('')
  const filters = params.get('filters') === '1'
  const context = useLocation()
  const [location, setLocation] = useState<ExploreReturn['position']>(() => (context.state as ExploreReturn | null)?.position)
  const viewport = boundsFrom(params.get('viewport'))
  const area = boundsFrom(params.get('area'))
  const { t, locale, runtime } = useApp()
  const view = params.get('view') === 'map' ? 'map' : 'list'
  const currentQuery = params.get('q') ?? ''
  const changed = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (!['view', 'page', 'pin', 'viewport', 'filters'].includes(key)) next.delete('page')
    if (!['view', 'pin', 'viewport', 'filters'].includes(key)) next.delete('pin')
    setParams(next, { replace: ['pin', 'viewport', 'filters'].includes(key), state: context.state })
  }
  useEffect(() => setQuery(currentQuery), [currentQuery])
  useEffect(() => {
    if (composing || query === currentQuery) return
    const handle = setTimeout(() => setParams(previous => {
      const next = new URLSearchParams(previous)
      if (query.trim()) next.set('q', query.trim())
      else next.delete('q')
      next.delete('page')
      next.delete('pin')
      return next
    }, { replace: true, state: context.state }), 320)
    return () => clearTimeout(handle)
  }, [query, currentQuery, composing, setParams, context.state])
  const filterKeys = ['region', 'tag', 'season', 'setting', 'needs', 'sort', 'area']
  const hasFilters = filterKeys.some(key => params.has(key))
  const clearSearch = () => { setQuery(''); changed('q', '') }
  function clearFilters() {
    const next = new URLSearchParams(params)
    for (const key of [...filterKeys, 'page', 'pin']) next.delete(key)
    if (query.trim()) next.set('q', query.trim())
    else next.delete('q')
    setLocation(null)
    setLocationError('')
    setParams(next, { state: { position: null } })
  }
  const apiParams = new URLSearchParams(params)
  for (const key of ['view', 'pin', 'viewport', 'filters', 'area']) apiParams.delete(key)
  apiParams.set('locale', locale)
  if (location) {
    apiParams.set('lat', location.lat.toFixed(3))
    apiParams.set('lng', location.lng.toFixed(3))
  } else if (apiParams.get('sort') === 'distance') apiParams.delete('sort')
  if (area) apiParams.set('area', area.join(','))
  const data = useRemote<Results<Place>>('/places?' + apiParams.toString())
  const returnState = { explore: { path: context.pathname + context.search, position: location } satisfies ExploreReturn }
  const setSelected = (id: string) => changed('pin', id)
  const chosen = data.data?.items.find(place => place.id === selected)
  const osm = data.data?.items.some(place => place.rights === 'ODbL 1.0')
  return <div className="shell page">
    <PageHead eyebrow="JEJU:ON" title={t('explore')}>{t('homeSearch')}</PageHead>
    <div className="card filter-box">
      <SearchBox label={t('search')} placeholder={t('homeSearch')} value={query} change={setQuery} onComposition={setComposing}/>
      <div className="filter-row">
        {[['region', regions], ['theme', themes]].map(([label, values]) => {
          const key = label === 'theme' ? 'tag' : String(label)
          return <Select key={key} label={t(String(label))} value={params.get(key) ?? ''} options={values as readonly string[]} empty={t('all')} onChange={value => changed(key, value)}/>
        })}
        <button className="button secondary" onClick={() => changed('filters', filters ? '' : '1')} aria-expanded={filters}><SlidersHorizontal size={17}/>{t('moreFilters')}</button>
        {hasFilters && <button className="text-button" onClick={clearFilters}>{t('clear')}</button>}
      </div>
      {filters && <div className="filter-row">
        {runtime && !runtime.production && <Select label={t('catalogMode')} value={params.get('catalog') ?? 'demo'}
          options={['demo', 'verified']} onChange={value => changed('catalog', value)}/>}
        <Select label={t('season')} value={params.get('season') ?? ''} options={['spring', 'summer', 'autumn', 'winter']} empty={t('all')} onChange={value => changed('season', value)}/>
        <Select label={t('setting')} value={params.get('setting') ?? ''} options={['indoor', 'outdoor', 'mixed']} empty={t('all')} onChange={value => changed('setting', value)}/>
        <Select label={t('place')} value={params.get('needs') ?? ''} empty={t('all')} options={['free', 'paid', 'parking', 'charging', 'accessible']} onChange={value => changed('needs', value)}/>
        <Select label={t('results')} value={params.get('sort') ?? 'relevant'} options={location ? ['relevant', 'name', 'distance'] : ['relevant', 'name']} onChange={value => changed('sort', value)}/>
        <button className="button secondary" onClick={() => {
          if (!navigator.geolocation) { setLocationError('positionUnavailable'); return }
          setLocationError('')
          navigator.geolocation.getCurrentPosition(pos => {
            const position = { lat: Number(pos.coords.latitude.toFixed(3)), lng: Number(pos.coords.longitude.toFixed(3)) }
            setLocation(position)
            const next = new URLSearchParams(params)
            next.set('sort', 'distance')
            next.delete('page')
            setParams(next, { state: { position } })
          }, () => setLocationError('locationDenied'), { timeout: 8000 })
        }}><Locate size={17}/>{t('location')}</button>
      </div>}
      <Alert>{locationError ? t(locationError) : ''}</Alert>
    </div>
    <div className="results-bar"><strong>{t('results')} {data.data?.total ?? '—'}</strong><div className="segmented">
      <button aria-pressed={view === 'list'} onClick={() => changed('view', 'list')}><List size={17}/>{t('list')}</button>
      <button aria-pressed={view === 'map'} onClick={() => changed('view', 'map')}><Map size={17}/>{t('map')}</button>
    </div></div>
    <RemoteBlock remote={data}>{result => <>
      {view === 'map' ? <div className="map-layout">
        <TravelMap points={result.items.map(place => ({ id: place.id, place }))} selected={selected} pick={setSelected}
          initialBounds={viewport ?? area ?? undefined} onViewport={bounds => changed('viewport', bounds.map(value => value.toFixed(6)).join(','))}
          onArea={bounds => {
            if (bounds) changed('area', bounds.map(value => value.toFixed(6)).join(','))
            else setParams(previous => {
              const next = new URLSearchParams(previous)
              for (const key of ['area', 'viewport', 'page', 'pin']) next.delete(key)
              return next
            })
          }}/>
        <div className="map-places card">{chosen && <PlaceCard place={chosen} active linkState={returnState}/>}
          {result.items.map(place => <div className="map-list-row" key={place.id}><button aria-pressed={selected === place.id} className="text-button" onClick={() => setSelected(place.id)}><MapPin size={15}/>{placeName(place, locale)}</button>
            <Link className="text-link" to={'/places/' + place.id} state={returnState} aria-label={placeName(place, locale)}><ExternalLink size={15}/></Link></div>)}
        </div>
      </div> : <div className="grid three">{result.items.map(place => <PlaceCard key={place.id} place={place} linkState={returnState}/>)}</div>}
      {result.total === 0 && !data.loading && query.trim() === currentQuery && <Empty action={<div className="actions">
        {query.trim() && <button className="button secondary" onClick={clearSearch}>{t('clearSearch')}</button>}
        {hasFilters && <button className="button secondary" onClick={clearFilters}>{t('removeFilters')}</button>}
      </div>}>{t('noResults')}</Empty>}
      {osm && <p className="muted">© <a className="text-link" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> · ODbL 1.0</p>}
      <Pagination data={result} page={Number(params.get('page') ?? 1)} setPage={page => changed('page', String(page))}/>
    </>}</RemoteBlock>
  </div>
}

function TourApiAdmission({ id }: { id: string }) {
  const { t } = useApp()
  const [requested, setRequested] = useState(false)
  const result = useRemote<TourApiFeeCheck>(requested ? '/places/' + id + '/tourapi-fee' : null)
  const fee = (amount: number | null) => amount === null ? t('unknown') : amount === 0 ? t('free') : <Money amount={amount}/>
  return <section className="place-hours" aria-label={t('tourApiFeeTitle')}>
    <h2>{t('tourApiFeeTitle')}</h2>
    {!requested ? <button className="button secondary" type="button" onClick={() => setRequested(true)}>{t('tourApiFeeLookup')}</button>
      : result.loading ? <Load small/>
      : result.error || !result.data ? <Alert retry={result.refresh}>{t(result.error || 'tourApiFeeUnavailable')}</Alert>
      : <>
        <p role="status">{t('tourApiFee_' + result.data.state)}</p>
        {result.data.candidate !== undefined && <dl className="facts small-facts">
          <div><dt>{t('tourApiCurrentFee')}</dt><dd>{fee(result.data.current)}</dd></div>
          <div><dt>{t('tourApiObservedFee')}</dt><dd>{fee(result.data.candidate)}</dd></div>
        </dl>}
        <p><a className="text-link" href={result.data.source} target="_blank" rel="noreferrer">{t('tourApiFeeSource')} <ExternalLink size={14}/></a>
          {' · '}{t('checkedOn')} <LocalDate value={result.data.checked}/></p>
      </>}
  </section>
}

function VisitJejuDetails({ id }: { id: string }) {
  const { t, locale } = useApp()
  const [requested, setRequested] = useState(false)
  const result = useRemote<VisitJejuResult>(requested ? '/places/' + id + '/visit-jeju?locale=' + locale : null)
  return <section className="place-hours">
    <h2>{t('visitJejuLiveDetails')}</h2>
    {!requested ? <button className="button secondary" type="button" onClick={() => setRequested(true)}>{t('visitJejuLookup')}</button>
      : result.loading ? <Load small/>
      : result.data?.data && result.data.at && !result.error ? <>
        <p><strong>{result.data.data.title}</strong>{result.data.data.address && <> · {result.data.data.address}</>}</p>
        {result.data.data.introduction && <p>{result.data.data.introduction}</p>}
        <p><a className="text-link" href={result.data.source} target="_blank" rel="noreferrer">{t('officialPlace')} <ExternalLink size={14}/></a>
          {' · '}{t('checkedOn')} <LocalDate value={result.data.at}/></p>
      </> : <Alert retry={result.refresh}>{t('visitJejuUnavailable')}</Alert>}
  </section>
}

export function PlaceDetail() {
  const { id } = useParams()
  const context = useLocation()
  const previous = (context.state as { explore?: ExploreReturn } | null)?.explore
  const back = previous && /^\/explore(?:\?|$)/.test(previous.path) ? previous.path : '/explore'
  const { t, locale, runtime } = useApp()
  const data = useRemote<Place>('/places/' + id)
  const [params, setParams] = useSearchParams()
  function setAdd(open: boolean) {
    const next = new URLSearchParams(params)
    if (open) next.set('add', '1')
    else next.delete('add')
    setParams(next, { replace: true, state: context.state })
  }
  function maybe(value: boolean | null) { return t(value === null ? 'unknown' : value ? 'available' : 'unavailable') }
  return <div className="shell page">
    <Link className="text-link back-link" to={back} state={previous}><ChevronLeft size={18}/>{t('explore')}</Link>
    <RemoteBlock remote={data}>{place => {
      const operation = place.operationEvidence
      const evidence = operation?.period && operation.period.through < localDate() ? undefined : operation
      const general = evidence && !evidence.period && !evidence.visited
      const seasonal = place.visitInfo?.hours ?? (general ? evidence.seasonalHours : undefined)
      const hours = general && !evidence.scopedHours ? evidence.hours : undefined
      const closure = general ? evidence.closure : undefined
      const admission = place.admissionInfo?.adult === place.price ? place.admissionInfo : undefined
      const fee = general && !admission ? evidence.fee : undefined
      return <>
      <PageHead eyebrow={t(place.region)} title={placeName(place, locale)} actions={<><Favorite id={place.id}/><button className="button primary" onClick={() => setAdd(true)}><Plus size={18}/>{t('addToTrip')}</button></>}>{t(place.category)} · {t(place.setting)}{!place.names[locale] && ' · ' + t('originalPlaceName')}</PageHead>
      <div className="detail-layout">
        <div className="card panel">
          <dl className="facts">
            <div><dt>{t('hours')}</dt><dd>{hours ?? (seasonal ? t('seasonalHours') : place.hours?.join('–') ?? (Object.values(place.hoursWeek ?? {}).some(windows => windows.length) ? t('weeklyHours') : t('unknown')))}</dd></div>
            <div><dt>{t('catalogClosure')}</dt><dd>{closure ?? (place.visitInfo?.firstMonday ? t('monthlyClosure')
              : Object.entries(place.hoursWeek ?? {}).filter(([, windows]) => !windows.length).map(([day]) => t(day)).join(', ')
                || place.catalogFacts?.find(fact => fact.closureNotice)?.closureNotice || t('unknown'))}</dd></div>
            <div><dt>{t('admission')}</dt><dd>{fee ?? <>{place.price === null ? t('unknown') : place.price === 0 ? t('free') : <Money amount={place.price}/>} {(admission || place.visitInfo?.adultAdmission || (place.price !== null && place.catalogFacts?.some(fact => fact.adultPrice === place.price))) && ' · ' + t('adultAdmission')}</>}</dd></div>
            <div><dt>{t('address')}</dt><dd>{place.address ?? t('unknown')}</dd></div>
            <div><dt>{t('visitMinutes')}</dt><dd>{place.minutes} {t('minute')} · {t('estimated')}</dd></div>
            <div><dt>{t('parking')}</dt><dd>{maybe(place.parking)}</dd></div>
            <div><dt>{t('charging')}</dt><dd>{maybe(place.charging)}</dd></div>
            <div><dt>{t('accessible')}</dt><dd>{maybe(place.accessible)}</dd></div>
          </dl>
          {admission && <section className="place-hours">
            <h2>{t('admissionDetails')}</h2>
            {(admission.youth !== undefined || admission.child !== undefined) && <dl className="facts small-facts">
              {admission.youth !== undefined && <div><dt>{t('youthAdmission')}</dt><dd>{admission.youth === 0 ? t('free') : <Money amount={admission.youth}/>}</dd></div>}
              {admission.child !== undefined && <div><dt>{t('childAdmission')}</dt><dd>{admission.child === 0 ? t('free') : <Money amount={admission.child}/>}</dd></div>}
            </dl>}
            {admission.note && <p lang="ko">{admission.note}</p>}
            <p><a className="text-link" href={admission.source} target="_blank" rel="noreferrer">{t('admissionSource')}</a>
              {' · '}{t('checkedOn')} <LocalDate value={admission.checked}/></p>
          </section>}
          {runtime?.tourApiFees && place.state === 'verified' && <TourApiAdmission key={place.id} id={place.id}/>}
          {evidence && <section className="place-hours">
            <h2>{t(evidence.visited ? 'operationReview' : 'operationResearch')}</h2>
            {evidence.period && <p>{t('operationPeriod')} <LocalDate value={evidence.period.from}/> – <LocalDate value={evidence.period.through}/></p>}
            {evidence.since && <p>{t('operationSince')} <LocalDate value={evidence.since}/></p>}
            {evidence.visited && <p>{t('operationVisitDate')} {evidence.visited.length === 7 ? <time dateTime={evidence.visited}>{evidence.visited}</time> : <LocalDate value={evidence.visited}/>}</p>}
            {((evidence.hours && !hours) || (evidence.closure && !closure) || (evidence.fee && !fee)) && <dl className="facts small-facts">
              {evidence.hours && !hours && <div><dt>{t('hours')}</dt><dd>{evidence.hours}</dd></div>}
              {evidence.closure && !closure && <div><dt>{t('catalogClosure')}</dt><dd>{evidence.closure}</dd></div>}
              {evidence.fee && !fee && <div><dt>{t('admission')}</dt><dd>{evidence.fee}</dd></div>}
            </dl>}
            <p><a className="text-link" href={evidence.source} target="_blank" rel="noreferrer">{t('operationSource')}</a>
              {evidence.comparison && <> · <a className="text-link" href={evidence.comparison} target="_blank" rel="noreferrer">{t('operationComparison')}</a></>}
              {' · '}{t('checkedOn')} <LocalDate value={evidence.checked}/>
              {evidence.sourceDate && <> · {t('operationSourceDate')} <LocalDate value={evidence.sourceDate}/></>}</p>
          </section>}
          {place.season && place.seasonSource && <p className="actions"><Badge tone="green">{t('seasonVerified')}</Badge>
            <a className="text-link" href={place.seasonSource} target="_blank" rel="noreferrer">{t(place.season)}<ExternalLink size={14}/></a></p>}
          {(!seasonal || place.visitInfo) && place.hoursWeek && Object.keys(place.hoursWeek).length > 0 && <section className="place-hours">
            <h2>{t('weeklyHours')}</h2>
            <dl className="weekly-hours">{(['Mo','Tu','We','Th','Fr','Sa','Su'] as const).map(day => {
              const windows = place.hoursWeek?.[day]
              return <div key={day}><dt>{t(day)}</dt><dd>{!windows ? t('unknown') : windows.length
                ? windows.map(window => window.join('–')).join(' / ') : t('closed')}</dd></div>
            })}</dl>
          </section>}
          {place.activityMonths && <p className="muted">{t('activityMonths')} {place.activityMonths.map(month => new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, month - 1)))).join(', ')}</p>}
          {seasonal && <section className="place-hours">
            <h2>{t('seasonalHours')}</h2>
            <ul>{seasonal.map(hours => <li key={hours.months.join('-')}>
              {hours.months.map(month => new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, month - 1)))).join(', ')}
              {' · '}{hours.open}–{hours.close}{' · '}{t('lastEntry')} {hours.lastEntry}</li>)}</ul>
          </section>}
          {place.description && <p>{place.description[locale] || place.description.ko}</p>}
          {place.infoDeskAccessible && <p className="muted">{t('infoDeskAccessible')}</p>}
          {place.island && <Alert>{t('islandConflict')}</Alert>}
          {runtime?.visitJeju && visitJejuContentId(place) && <VisitJejuDetails key={place.id} id={place.id}/>}
          <details className="place-hours place-sources">
            <summary>{t('placeSources')}</summary>
            <div className="actions"><Badge tone="amber">{t(place.state)}</Badge><span className="muted">{t('updated')} <LocalDate value={place.updated}/></span></div>
            <dl className="facts small-facts">
              <div><dt>{t('coordinates')}</dt><dd>{place.lat.toFixed(3)}, {place.lng.toFixed(3)}</dd></div>
            </dl>
            {place.locationSource && <p><a className="text-link" href={place.locationSource} target="_blank" rel="noreferrer">{t('locationSource')}</a></p>}
            {place.hoursSource && <a className="text-link" href={place.hoursSource} target="_blank" rel="noreferrer">{t('hoursSource')}</a>}
            {place.visitInfo && <p><a className="text-link" href={place.visitInfo.source} target="_blank" rel="noreferrer">{t('officialPlace')} <ExternalLink size={14}/></a>
              {' · '}{t('checkedOn')} <LocalDate value={place.visitInfo.checked}/></p>}
            {!!place.catalogFacts?.length && <h3>{t('catalogEvidence')}</h3>}
            {place.catalogFacts?.map(fact => <section key={fact.provider} className="place-hours">
              <p><a className="text-link" href={fact.source} target="_blank" rel="noreferrer">
                {t(fact.provider === 'museum' ? 'museumStandard' : fact.provider)} <ExternalLink size={14}/>
              </a>{' · '}{t('catalogDate')} <LocalDate value={fact.observed}/></p>
              <dl className="facts small-facts">
                {fact.rest && <div><dt>{t('catalogBreak')}</dt><dd>{fact.rest.join('–')}</dd></div>}
                {fact.holidayHours && <div><dt>{t('catalogHolidayHours')}</dt><dd>{fact.holidayHours.join('–')}</dd></div>}
                {fact.openingNotice && <div><dt>{t('hours')}</dt><dd>{fact.openingNotice}</dd></div>}
                {fact.closureNotice && <div><dt>{t('catalogClosure')}</dt><dd>{fact.closureNotice}</dd></div>}
                {fact.admissionNotice && <div><dt>{t('catalogAdmission')}</dt><dd>{fact.admissionNotice}</dd></div>}
                {fact.facilityNote && <div><dt>{t('catalogFacilities')}</dt><dd>{fact.facilityNote}</dd></div>}
                {catalogFacilityKeys.map(key => {
                  const value = fact.facilities?.[key]
                  return value !== undefined && <div key={key}><dt>{t(key)}</dt><dd>{maybe(value)}</dd></div>
                })}
              </dl>
            </section>)}
            <p className="muted">{t(place.state === 'demo' ? 'placeNotice' : 'verifiedPlaceNotice')} · {t('regionPolicy')}</p>
            {place.rights && <p className="muted">{t('dataRights')} · {place.rights}{place.rights === 'ODbL 1.0' && <> · <a className="text-link" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></>}</p>}
            <a className="text-link" href={place.source} target="_blank" rel="noreferrer">{t(place.state === 'demo' ? 'officialPlace' : 'recordSource')}<ExternalLink size={16}/></a>
          </details>
        </div>
        <PlaceImage className="detail-image" place={place}/>
      </div>
      {params.has('add') && <AddPlaceToTrip place={place} onClose={() => setAdd(false)}
        preferSaved={params.get('add') === 'saved'}/>}
    </>}}</RemoteBlock>
  </div>
}

import { transportAnchor, transportAnchors } from '../domain/anchors'
import { PrivateAnchorPicker } from './private-anchor'
import { nameTerms, searchTerm } from '../domain/catalog'
import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { addDays, costTypes, dateSpan, defaultPrefs, localDate, modes, parties, planPlaceConflicts, preferencesSchema, regions, themes,
  type Place, type Preferences, type Trip, type Warning } from '../domain/model'
import { api, readLocal, writeLocal } from '../app/api'
import { useApp } from '../app/state'
import { Alert, Arrow, Check, Field, Load, Money, PageHead, Pills, SearchBox, Select, placeName } from '../ui/common'
import { draftPath, saveDraft } from './trip-draft'

export function PlacePicker({ label, value, change, optional = true, choices, searchLabel, quickPlaces, arrival = false }: {
  label: string; value: string | null; change: (id: string | null) => void; optional?: boolean; choices?: Place[]; searchLabel?: string; quickPlaces?: Place[]; arrival?: boolean
}) {
  const { places, locale, t } = useApp()
  const [query, setQuery] = useState('')
  const heading = useId()
  const list = [...(quickPlaces ?? []), ...(choices ?? places)]
  const group = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const searchable = list.length > 50
  const term = searchTerm(query)
  const matches = term ? list.filter(place => [...nameTerms(place), place.address ?? ''].some(name => searchTerm(name).includes(term))) : []
  const focusSearch = () => input.current?.focus()
  function choose(id: string | null) {
    change(id)
    setQuery('')
    focusSearch()
  }
  if (searchLabel) return <div ref={group} className="planner-place-search" role="group" aria-labelledby={heading}
    onKeyDown={event => {
      if (event.key === 'ArrowDown' && event.target instanceof HTMLInputElement && matches.length && !event.nativeEvent.isComposing) {
        event.preventDefault()
        group.current?.querySelector<HTMLButtonElement>('.picker-results button')?.focus()
      }
    }}>
    <h3 id={heading}>{label}</h3>
    <SearchBox label={searchLabel} value={query} change={setQuery} placeholder={searchLabel} inputRef={input}/>
    {!term && !value && !!quickPlaces?.length && <div className="anchor-shortcuts">
      {quickPlaces.map(place => <button type="button" className="button secondary small" key={place.id}
        onClick={() => choose(place.id)}><span>{placeName(place, locale)}<small>{place.address}</small></span></button>)}
    </div>}
    {quickPlaces?.some(place => place.rights) && !term && !value &&
      <small><a className="text-link" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></small>}
    <small className="muted">{t('departureSingle')}</small>
    {value && <div className="selected-departure actions">
      <span role="status"><strong>{placeName(list.find(place => place.id === value), locale, value)}</strong></span>
      {arrival && <button className="text-button" type="button" onClick={() => { setQuery(''); focusSearch() }}>{t('changeArrival')}</button>}
      <button className="text-button" type="button" onClick={() => choose(null)}>{t(arrival ? 'clearArrival' : 'clearDeparture')}</button>
    </div>}
    {term && (matches.length ? <div className="picker-results departure-options">{matches.slice(0, 10).map(place =>
      <button key={place.id} className="text-button" type="button" onClick={() => choose(place.id)}>{placeName(place, locale)}<Arrow/></button>)}</div>
      : <NoPlaceMatches clear={() => { setQuery(''); focusSearch() }}/>)}
  </div>
  const visible = searchable && term ? list.filter(place => place.id === value || matches.includes(place)) : list
  const picker = <Select label={label} value={value ?? ''} empty={optional ? t('optional') : t('place')} onChange={id => change(id || null)}
    options={visible.map(place => [place.id, placeName(place, locale)])}/>
  return searchable ? <div className="form-stack">
    <SearchBox label={label + ' · ' + t('search')} value={query} change={setQuery} placeholder={t('defaultPlaceSearch')} inputRef={input}/>
    {picker}
    {term && !matches.length && <NoPlaceMatches clear={() => { setQuery(''); focusSearch() }}/>}
  </div> : picker
}
function NoPlaceMatches({ clear }: { clear: () => void }) {
  const { t } = useApp()
  return <div className="search-empty">
    <p className="muted" role="status">{t('noResults')}</p>
    <button className="text-button" type="button" onClick={clear}>{t('clearSearch')}</button>
  </div>
}
export function MultiPlaces({ label, values, change, limit = 20, choices, searchLabel, help }: { label: string; values: string[]; change: (values: string[]) => void; limit?: number; choices?: Place[]; searchLabel?: string; help?: string }) {
  const { places, locale, t } = useApp()
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState(false)
  const heading = useId()
  const input = useRef<HTMLInputElement>(null)
  const term = searchTerm(search)
  const results = (choices ?? places).filter(place => !values.includes(place.id) && nameTerms(place).some(name => searchTerm(name).includes(term)))
  const name = (id: string) => placeName(places.find(place => place.id === id), locale, id)
  const searchBox = <SearchBox label={searchLabel ?? label} placeholder={searchLabel ?? t('defaultPlaceSearch')} value={search} change={setSearch} inputRef={input} descriptionId={help ? heading + '-help' : undefined}/>
  const selected = values.length > 0 && <div className="pills">{values.map(id => <button className="pill" type="button" aria-pressed="true" key={id}
    onClick={() => change(values.filter(value => value !== id))}>{name(id)} ×</button>)}</div>
  const matches = <div className="picker-results">{results.slice(0, 10).map(place => {
    const name = placeName(place, locale) + ' +'
    const detail = heading + '-' + place.id
    return <button key={place.id} className="text-button place-picker-option" type="button" disabled={values.length >= limit}
      aria-label={name} aria-describedby={detail} onClick={() => { change([...values, place.id]); if (searchLabel) setSearch('') }}>
      <span>{name}</span><small id={detail}>{t(place.region)}{place.address && ' · ' + place.address}</small>
    </button>
  })}</div>
  const noMatches = <NoPlaceMatches clear={() => { setSearch(''); input.current?.focus() }}/>
  if (searchLabel) return <div className="planner-place-search" role="group" aria-labelledby={heading}>
    <h3 id={heading}>{label}</h3>
    {searchBox}
    <small id={help ? heading + '-help' : undefined} className="muted">{help ?? t('requiredMultiple')}</small>
    {selected}
    {term && (results.length > 0 ? matches : noMatches)}
  </div>
  return <details className="picker" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{label}{values.length ? ' · ' + values.length : ''}</summary>
    {expanded && <>{searchBox}{selected}{term && !results.length ? noMatches : matches}</>}
  </details>
}
function toggle<T>(values: T[], value: T, limit: number): T[] {
  return values.includes(value) ? values.filter(item => item !== value) : values.length < limit ? [...values, value] : values
}
export function CheckInField({ value, change, hasLodging, disabled }: {
  value: string; change: (time: string) => void; hasLodging: boolean; disabled?: boolean
}) {
  const { t } = useApp()
  const hint = useId()
  return <div className="form-stack planner-check-in">
    <Field label={t('firstCheckIn')}>
      <input type="time" max="23:39" value={value} disabled={disabled} aria-describedby={!hasLodging ? hint : undefined}
        onChange={event => change(event.target.value)}/>
    </Field>
    <div className="pills" role="group" aria-label={t('checkInQuickTimes')}>
      {['14:00', '15:00', '16:00', '17:00'].map(time => <button type="button" className="pill" key={time}
        aria-pressed={value === time} disabled={disabled} onClick={() => change(time)}>{time}</button>)}
      {value && <button className="text-button" type="button" disabled={disabled} onClick={() => change('')}>{t('clearCheckIn')}</button>}
    </div>
    {!hasLodging && <small id={hint} className="muted">{t('chooseLodgingForCheckIn')}</small>}
  </div>
}

export function PreferencesFields({ value: p, change, fixedStart = false }: {
  value: Preferences; change: (p: Preferences) => void; fixedStart?: boolean
}) {
  const { t, locale, places, runtime } = useApp()
  const catalog = runtime?.production ? 'verified' : p.catalog ?? 'demo'
  const choices = places.filter(place => place.state === catalog)
  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]) => change({ ...p, [key]: value })
  const startControl = useRef<HTMLInputElement>(null)
  const conflictPanel = useRef<HTMLDivElement>(null)
  const daily = !fixedStart || p.dailyAnchors
  const conflicts = fixedStart ? [] : planPlaceConflicts(p)
  function changePlaces(field: 'required' | 'exclude', values: string[]) {
    const next = { ...p, [field]: values }
    change(next)
    const addedConflict = planPlaceConflicts(next).find(id => !p[field].includes(id))
    if (addedConflict && !fixedStart) requestAnimationFrame(() => {
      conflictPanel.current?.querySelector<HTMLButtonElement>('[data-place="' + addedConflict + '"] button')?.focus()
    })
  }
  const past = !fixedStart && p.start !== '' && p.start < localDate()
  const partyFields = <>
    <Select label={t('party')} value={p.party} options={parties} onChange={value => set('party', value as Preferences['party'])}/>
    <Field label={t('size')}><input type="number" required min={1} max={12} value={p.size || ''} onChange={e => set('size', Number(e.target.value))}/></Field>
  </>
  function changeStart(start: string) {
    const length = dateSpan(p.start, p.end)
    const duration = Number.isFinite(length) ? Math.max(1, Math.min(length, 14)) : 1
    const end = start && Number.isFinite(Date.parse(start)) ? addDays(start, duration - 1) : p.end
    change({ ...p, start, end })
  }
  const dateFields = <div className="form-grid">
    <Field label={t('start')}><input ref={startControl} type="date" aria-describedby={past ? 'planner-past-date' : undefined} required disabled={fixedStart} value={p.start} onChange={e => changeStart(e.target.value)}/></Field>
    <Field label={t('end')}><input type="date" required min={p.start} value={p.end} onChange={e => set('end', e.target.value)}/></Field>
  </div>
  const arrivalFields = <div className="form-grid">
    {daily ? <>
      <div className="full form-stack">
        <PlacePicker arrival label={t('lastArrival')} searchLabel={t('lastArrivalSearch')} quickPlaces={transportAnchors}
          choices={choices} value={p.to} change={value => change({ ...p, to: value, returnPoint: undefined })}/>
        <details className="picker"><summary>{t(p.mode === 'car' ? 'returnSearch' : 'destinationAddressSearch')}</summary>
          <PrivateAnchorPicker scope="arrival" carReturn={p.mode === 'car'} value={p.returnPoint}
            change={value => change({ ...p, to: value ? null : p.to, returnPoint: value })}/>
        </details>
      </div>
      <Field label={t('arrivalBy')}><input type="time" value={p.arrivalBy ?? ''} onChange={e => set('arrivalBy', e.target.value || undefined)}/></Field>
    </> : <>
      <PlacePicker label={t('to')} choices={choices} value={p.to} change={value => set('to', value)}/>
      <PlacePicker label={t('stay')} choices={choices} value={p.stay} change={value => set('stay', value)}/>
      <Field label={t('deadline')}><input type="time" required value={p.deadline} onChange={e => set('deadline', e.target.value)}/></Field>
    </>}
  </div>
  const additionalFields = <div className="form-stack">
    <div className="form-grid">
      <Field label={t('budget')}><input type="number" min="0" max="100000000" placeholder={t('optional')} value={p.budget ?? ''} onChange={e => set('budget', e.target.value === '' ? null : Number(e.target.value))}/></Field>
      <Select label={t('budgetScope')} options={['group', 'person']} value={p.budgetScope} onChange={value => set('budgetScope', value as Preferences['budgetScope'])}/>
      {p.mode === 'car' && <Select label={t('driving')} options={['beginner', 'regular', 'experienced']} value={p.driving} onChange={value => set('driving', value as Preferences['driving'])}/>}
    </div>
    <fieldset><legend>{t('costScope')}</legend><Pills label={t('costScope')} choices={costTypes} active={p.include}
      toggle={key => set('include', toggle(p.include, key as Preferences['include'][number], 4))}/></fieldset>
    {p.include.includes('other') && <Field label={t('extra')}><input type="number" min={0} max={100000000} value={p.extra} onChange={e => set('extra', Number(e.target.value))}/></Field>}
    <Check label={t('breaks')} checked={p.breaks} onChange={value => set('breaks', value)}/>
    <Check label={t('consent')} checked={p.consent} onChange={value => set('consent', value)}/>
  </div>
  const detailFields = <div className="form-stack planner-detail-fields">
    <div className="form-grid">
      {fixedStart && partyFields}
      {!fixedStart && !runtime?.production && <Select label={t('catalogMode')} value={catalog} options={['demo', 'verified']}
        onChange={value => set('catalog', value as Preferences['catalog'])}/>}
      <Select label={t('region')} value={p.region} options={regions} empty={t('all')} onChange={value => set('region', value as Preferences['region'])}/>
      <Select label={t('pace')} options={['relaxed', 'balanced', 'active']} value={p.pace} onChange={value => set('pace', value as Preferences['pace'])}/>
    </div>
    <fieldset><legend>{t('interests')}</legend><Pills label={t('interests')} choices={themes} active={p.interests}
      toggle={tag => set('interests', toggle(p.interests, tag as Preferences['interests'][number], 5))}/></fieldset>
    {fixedStart ? <>
      <MultiPlaces label={t('visited')} choices={choices} values={p.visited} change={values => set('visited', values)}/>
      <MultiPlaces label={t('exclude')} choices={choices} values={p.exclude} change={values => set('exclude', values)}/>
    </> : <MultiPlaces label={t('plannerExclude')} searchLabel={t('plannerExcludeSearch')} help={t('plannerExcludeHelp')}
      limit={40} choices={choices} values={p.exclude} change={values => changePlaces('exclude', values)}/>}
    {fixedStart ? <>{arrivalFields}{additionalFields}</> : <>
      <details className="picker planner-detail-section"><summary>{t('plannerArrivalSettings')}</summary>{arrivalFields}</details>
      <details className="picker planner-detail-section"><summary>{t('plannerAdditionalSettings')}</summary>{additionalFields}</details>
    </>}
  </div>
  return <div className="form-stack planner-fields">
    <div className="planner-primary">
      {dateFields}
      {past && <div className="notice planner-past"><span id="planner-past-date">{t('plannerPastDates')}</span>
        <button className="text-button" type="button" onClick={() => startControl.current?.focus()}>{t('pickNewDates')}</button>
      </div>}
      <Select label={t('mode')} options={modes} value={p.mode} onChange={value => change({ ...p, mode: value as Preferences['mode'], pickupPoint: value === 'car' ? p.pickupPoint : undefined })}/>
      <MultiPlaces label={t(fixedStart ? 'required' : 'plannerMustVisit')} choices={choices} values={p.required}
        change={values => changePlaces('required', values)} searchLabel={fixedStart ? undefined : t('plannerRequiredSearch')}/>
      {conflicts.length > 0 && <div ref={conflictPanel} className="planner-place-conflicts form-stack" data-plan-place-conflict>
        <Alert>{t('planPlaceConflict')}</Alert>
        {conflicts.map(id => {
          const name = placeName(places.find(place => place.id === id), locale, id)
          return <div key={id} data-place={id} className="form-stack">
            <strong>{name}</strong>
            <div className="actions">
              <button type="button" className="button secondary small" aria-label={t('removeFromExcluded') + ' · ' + name}
                onClick={() => set('exclude', p.exclude.filter(value => value !== id))}>{t('removeFromExcluded')}</button>
              <button type="button" className="button secondary small" aria-label={t('removeFromRequired') + ' · ' + name}
                onClick={() => set('required', p.required.filter(value => value !== id))}>{t('removeFromRequired')}</button>
            </div>
          </div>
        })}
      </div>}
      <div className="full form-stack">
        {!p.pickupPoint && <PlacePicker label={t(daily ? 'firstDeparture' : 'from')} choices={choices} value={p.from} change={value => change({ ...p, from: value, departurePoint: value ? undefined : p.departurePoint })}
          searchLabel={daily ? t('plannerDepartureSearch') : undefined} quickPlaces={daily ? transportAnchors : undefined}/>}
        {!fixedStart && <div className="form-grid">{partyFields}</div>}
        {daily && <>
          {!p.pickupPoint && <details className="picker" open={p.departurePoint ? true : undefined}><summary>{t('departureAddress')}</summary>
            <PrivateAnchorPicker scope="departure" value={p.departurePoint}
              change={value => change({ ...p, departurePoint: value, from: value ? null : p.from })}/>
          </details>}
          {p.mode === 'car' && <details className="picker" open={p.pickupPoint ? true : undefined}><summary>{t('rentalPickup')}</summary>
            <p className="muted">{t('pickupStartsTrip')}</p>
            <PrivateAnchorPicker scope="pickup" value={p.pickupPoint} change={value => set('pickupPoint', value)}/>
          </details>}
          <div className="form-stack" data-planner-lodging>
            <PrivateAnchorPicker scope="lodging" value={p.lodging}
              change={value => change({ ...p, stay: value ? null : p.stay, lodging: value,
                checkInAt: fixedStart && !value ? undefined : p.checkInAt })}/>
            {(!fixedStart || p.lodging) && <CheckInField value={p.checkInAt ?? ''} hasLodging={Boolean(p.lodging)}
              change={time => set('checkInAt', time || undefined)}/>}
          </div>
          {p.stay && <div className="selected-departure actions">
            <strong>{placeName(choices.find(place => place.id === p.stay), locale, p.stay)}</strong>
            <button className="text-button" type="button" onClick={() => set('stay', null)}>{t('clearAnchor')}</button>
          </div>}
        </>}
      </div>
    </div>
    {fixedStart ? detailFields : <details className="planner-extra">
      <summary><SlidersHorizontal size={17} aria-hidden="true"/>{t('plannerMore')}<ChevronDown className="planner-disclosure" size={17} aria-hidden="true"/></summary>
      {detailFields}
    </details>}
  </div>
}
const singleRefs = ['from', 'to', 'stay'] as const
const multiRefs = ['required', 'exclude', 'visited'] as const

function catalogPreferences(prefs: Preferences, catalog: Place['state'], places: Place[]): { prefs: Preferences; removed: { field: string; id: string }[] } {
  const ids = new Set(places.filter(place => place.state === catalog).map(place => place.id))
  const next = { ...prefs, dailyAnchors: true as const, catalog, age: '' as const }
  const removed: { field: string; id: string }[] = []
  for (const field of singleRefs) {
    const id = next[field]
    if (id && !ids.has(id) && (field === 'stay' || !transportAnchor(id))) {
      removed.push({ field, id })
      next[field] = null
    }
  }
  for (const field of multiRefs) next[field] = next[field].filter(id => {
    if (ids.has(id)) return true
    removed.push({ field, id })
    return false
  })
  return { prefs: next, removed }
}

export default function Planner() {
  const { t, catalogError, reloadCatalog, runtime, places, runtimeError, reloadRuntime } = useApp()
  const [params] = useSearchParams()
  const location = useLocation()
  const reviewRequired = location.state?.reviewRequired === true
  const requested = params.get('catalog') === 'verified'
  if (!runtime || places.length === 0) return <div className="shell page planner-page">
    <PageHead title={t('plan')}/>
    {runtimeError ? <Alert retry={reloadRuntime}>{t(runtimeError)}</Alert> : catalogError ? <Alert retry={reloadCatalog}>{t(catalogError)}</Alert> : <Load/>}
  </div>
  return <PlannerForm key={String(requested)} forceVerified={runtime.production || requested} reviewRequired={reviewRequired}/>
}

function PlannerForm({ forceVerified, reviewRequired }: { forceVerified: boolean; reviewRequired: boolean }) {
  const { t, catalogError, reloadCatalog, places, locale } = useApp()
  const nav = useNavigate()
  const [form, setForm] = useState(() => {
    const cached = readLocal<Partial<Preferences> | null>('jeju.planPrefs', null)
    const time = cached?.checkInAt
    const checkInAt = typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) && time <= '23:39' ? time : undefined
    const parsed = preferencesSchema.safeParse({ ...cached, checkInAt: undefined })
    const prefs = parsed.success ? { ...parsed.data, checkInAt } : defaultPrefs()
    return catalogPreferences(prefs, forceVerified ? 'verified' : prefs.catalog ?? 'demo', places)
  })
  const { prefs: p, removed } = form
  const name = (id: string) => placeName(places.find(place => place.id === id), locale, id)
  function setPrefs(next: Preferences) {
    if (next.catalog !== p.catalog) setForm(catalogPreferences(next, next.catalog ?? 'demo', places))
    else setForm(previous => ({ ...previous, prefs: next }))
  }
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => writeLocal('jeju.planPrefs', p), [p])
  const retryNotice = useRef<HTMLParagraphElement>(null)
  useEffect(() => { retryNotice.current?.focus() }, [])
  return <div className="shell page planner-page">
    <PageHead title={t('plan')}/>
    {catalogError && <Alert retry={reloadCatalog}>{t(catalogError)}</Alert>}
    <form className="card panel planner-form" noValidate onSubmit={async event => {
      event.preventDefault()
      if (loading) return
      const fields = event.currentTarget
      if (planPlaceConflicts(p).length) {
        fields.querySelector<HTMLButtonElement>('[data-plan-place-conflict] button')?.focus()
        return
      }
      const length = dateSpan(p.start, p.end)
      if (!Number.isFinite(length) || length < 1 || length > 14) {
        setError('dates')
        fields.querySelector<HTMLInputElement>('input[type="date"]:not(:disabled)')?.focus()
        return
      }
      if (p.checkInAt && !p.lodging) {
        setError('checkInNeedsLodging')
        fields.querySelector<HTMLInputElement>('[data-planner-lodging] input[type="search"]')?.focus()
        return
      }
      const invalid = fields.querySelector<HTMLInputElement>('input:invalid, select:invalid')
      if (invalid) {
        for (let section = invalid.closest('details'); section; section = section.parentElement?.closest('details') ?? null) {
          section.open = true
        }
        setError(invalid.type === 'time' && invalid.validity.rangeOverflow ? 'lateCheckIn' : 'invalid')
        invalid.reportValidity()
        invalid.focus()
        return
      }
      if (!preferencesSchema.safeParse(p).success) { setError('invalid'); return }
      setError('')
      setLoading(true)
      try {
        const key = crypto.randomUUID()
        const output = await api<{ trip: Trip; warnings: Warning[] }>('/plans/generate', 'POST', { prefs: p, title: t('defaultTitle'), key })
        saveDraft(output.trip)
        nav(draftPath(output.trip.id), { state: { warnings: output.warnings, draft: output.trip } })
      } catch (error) {
        setError((error as { code: string }).code)
      } finally { setLoading(false) }
    }}>
      <h2>{t('plannerEssentials')}</h2>
      {reviewRequired && <p className="notice" ref={retryNotice} tabIndex={-1}>{t('requiredRetryPlan')}</p>}
      {removed.length > 0 && <Alert>{t('catalogRefsRemoved')} {removed.map(({ field, id }) => t(field === 'exclude' ? 'plannerExclude' : field) + ' · ' + name(id)).join(' / ')}</Alert>}
      <PreferencesFields value={p} change={setPrefs}/>
      <div className="planner-condition-summary muted" role="group" aria-label={t('appliedConditions')}>
        {p.start && p.end && dateSpan(p.start, p.end) > 0 && <span>{dateSpan(p.start, p.end)} {t('days')}</span>}
        {p.size > 0 && <span>{t('size')} {p.size}</span>}
        {p.region && <span>{t(p.region)}</span>}
        {p.budget !== null && <span>{t('budgetShort')} {t(p.budgetScope)} <Money amount={p.budget}/></span>}
        {p.arrivalBy && <span>{t('arrivalDeadlineShort')} {p.arrivalBy}</span>}
        {p.checkInAt && p.lodging && <span>{t('lodgingCheckIn')} {p.checkInAt}</span>}
      </div>
      <div className="form-actions planner-submit">
        <Alert>{error ? t(error) : ''}</Alert>
        <button className="button primary" disabled={loading}>{loading ? <Load small/> : <Sparkles size={17}/>}
          {t(loading ? 'generating' : 'generate')}{!loading && <Arrow/>}
        </button>
      </div>
    </form>
  </div>
}

import { nameTerms, searchTerm } from '../domain/catalog'
import { useEffect, useId, useState } from 'react'
import { ChevronDown, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { costTypes, dateSpan, defaultPrefs, modes, parties, preferencesSchema, regions, themes,
  type Place, type Preferences, type Trip, type Warning } from '../domain/model'
import { api, readLocal, writeLocal } from '../app/api'
import { useApp } from '../app/state'
import { Alert, Arrow, Badge, Check, Field, Load, PageHead, Pills, SearchBox, Select, placeName } from '../ui/common'
import { draftPath, saveDraft } from './trip-draft'

export function PlacePicker({ label, value, change, optional = true, choices, searchLabel }: {
  label: string; value: string | null; change: (id: string | null) => void; optional?: boolean; choices?: Place[]; searchLabel?: string
}) {
  const { places, locale, t } = useApp()
  const [query, setQuery] = useState('')
  const heading = useId()
  const list = choices ?? places
  const searchable = Boolean(searchLabel) || list.length > 50
  const term = searchTerm(query)
  const visible = searchable && term ? list.filter(place => place.id === value
    || nameTerms(place).some(name => searchTerm(name).includes(term))) : list
  const picker = <Select label={label} value={value ?? ''} empty={optional ? t('optional') : t('place')} onChange={id => change(id || null)}
    className={searchLabel ? 'planner-place-select' : undefined} options={visible.map(place => [place.id, placeName(place, locale)])}/>
  if (searchLabel) return <div className="planner-place-search" role="group" aria-labelledby={heading}>
    <h3 id={heading}>{label}</h3>
    <SearchBox label={searchLabel} value={query} change={setQuery} placeholder={searchLabel}/>
    {picker}
    {visible.length === 0 && <p className="muted" role="status">{t('noResults')}</p>}
  </div>
  return searchable ? <div className="form-stack">
    <SearchBox label={label + ' · ' + t('search')} value={query} change={setQuery} placeholder={t('defaultPlaceSearch')}/>
    {picker}
    {visible.length === 0 && <p className="muted" role="status">{t('noResults')}</p>}
  </div> : picker
}
export function MultiPlaces({ label, values, change, limit = 20, choices, searchLabel }: { label: string; values: string[]; change: (values: string[]) => void; limit?: number; choices?: Place[]; searchLabel?: string }) {
  const { places, locale, t } = useApp()
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState(false)
  const heading = useId()
  const term = searchTerm(search)
  const results = (choices ?? places).filter(place => !values.includes(place.id) && nameTerms(place).some(name => searchTerm(name).includes(term)))
  const name = (id: string) => placeName(places.find(place => place.id === id), locale, id)
  const searchBox = <SearchBox label={searchLabel ?? label} placeholder={searchLabel ?? t('defaultPlaceSearch')} value={search} change={setSearch}/>
  const selected = values.length > 0 && <div className="pills">{values.map(id => <button className="pill" type="button" aria-pressed="true" key={id}
    onClick={() => change(values.filter(value => value !== id))}>{name(id)} ×</button>)}</div>
  const matches = <div className="picker-results">{results.slice(0, 10).map(place => <button key={place.id} className="text-button" type="button" disabled={values.length >= limit}
    onClick={() => { change([...values, place.id]); if (searchLabel) setSearch('') }}>{placeName(place, locale)} +</button>)}</div>
  if (searchLabel) return <div className="planner-place-search" role="group" aria-labelledby={heading}>
    <h3 id={heading}>{label}</h3>
    {searchBox}
    {selected}
    {term && (results.length > 0 ? matches : <p className="muted" role="status">{t('noResults')}</p>)}
  </div>
  return <details className="picker" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{label}{values.length ? ' · ' + values.length : ''}</summary>
    {expanded && <>{searchBox}{selected}{matches}</>}
  </details>
}
function toggle<T>(values: T[], value: T, limit: number): T[] {
  return values.includes(value) ? values.filter(item => item !== value) : values.length < limit ? [...values, value] : values
}
export function PreferencesFields({ value: p, change, fixedStart = false }: {
  value: Preferences; change: (p: Preferences) => void; fixedStart?: boolean
}) {
  const { t, places, runtime } = useApp()
  const catalog = runtime?.production ? 'verified' : p.catalog ?? 'demo'
  const choices = places.filter(place => place.state === catalog)
  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]) => change({ ...p, [key]: value })
  const dateFields = <div className="form-grid">
    <Field label={t('start')}><input type="date" required disabled={fixedStart} value={p.start} onChange={e => set('start', e.target.value)}/></Field>
    <Field label={t('end')}><input type="date" required min={p.start} value={p.end} onChange={e => set('end', e.target.value)}/></Field>
  </div>
  const detailFields = <div className="form-stack planner-detail-fields">
    <div className="form-grid">
      <Select label={t('party')} value={p.party} options={parties} onChange={value => set('party', value as Preferences['party'])}/>
      <Field label={t('size')}><input type="number" required min={1} max={12} value={p.size || ''} onChange={e => set('size', Number(e.target.value))}/></Field>
      {!fixedStart && <Select label={t('catalogMode')} value={catalog} options={runtime?.production ? ['verified'] : ['demo', 'verified']}
        onChange={value => set('catalog', value as Preferences['catalog'])}/>}
      <Select label={t('region')} value={p.region} options={regions} empty={t('all')} onChange={value => set('region', value as Preferences['region'])}/>
      <Select label={t('pace')} options={['relaxed', 'balanced', 'active']} value={p.pace} onChange={value => set('pace', value as Preferences['pace'])}/>
      {p.mode === 'car' && <Select label={t('driving')} options={['beginner', 'regular', 'experienced']} value={p.driving} onChange={value => set('driving', value as Preferences['driving'])}/>}
    </div>
    <fieldset><legend>{t('interests')}</legend><Pills label={t('interests')} choices={themes} active={p.interests}
      toggle={tag => set('interests', toggle(p.interests, tag as Preferences['interests'][number], 5))}/></fieldset>
    <MultiPlaces label={t('visited')} choices={choices} values={p.visited} change={values => set('visited', values)}/>
    <MultiPlaces label={t('exclude')} choices={choices} values={p.exclude} change={values => set('exclude', values)}/>
    <div className="form-grid">
      <PlacePicker label={t('to')} choices={choices} value={p.to} change={value => set('to', value)}/>
      <PlacePicker label={t('stay')} choices={choices} value={p.stay} change={value => set('stay', value)}/>
      <Field label={t('deadline')}><input type="time" required value={p.deadline} onChange={e => set('deadline', e.target.value)}/></Field>
      <Field label={t('budget')}><input type="number" min="0" max="100000000" placeholder={t('optional')} value={p.budget ?? ''} onChange={e => set('budget', e.target.value === '' ? null : Number(e.target.value))}/></Field>
      <Select label={t('person')} options={['group', 'person']} value={p.budgetScope} onChange={value => set('budgetScope', value as Preferences['budgetScope'])}/>
    </div>
    <fieldset><legend>{t('costScope')}</legend><Pills label={t('costScope')} choices={costTypes} active={p.include}
      toggle={key => set('include', toggle(p.include, key as Preferences['include'][number], 4))}/></fieldset>
    {p.include.includes('other') && <Field label={t('extra')}><input type="number" min={0} max={100000000} value={p.extra} onChange={e => set('extra', Number(e.target.value))}/></Field>}
    <Check label={t('breaks')} checked={p.breaks} onChange={value => set('breaks', value)}/>
    <Check label={t('consent')} checked={p.consent} onChange={value => set('consent', value)}/>
  </div>
  return <div className="form-stack planner-fields">
    <div className="planner-primary">
      {dateFields}
      <Select label={t('mode')} options={modes} value={p.mode} onChange={value => set('mode', value as Preferences['mode'])}/>
      <MultiPlaces label={t(fixedStart ? 'required' : 'plannerMustVisit')} choices={choices} values={p.required}
        change={values => set('required', values)} searchLabel={fixedStart ? undefined : t('plannerRequiredSearch')}/>
      <PlacePicker label={t('from')} choices={choices} value={p.from} change={value => set('from', value)}
        searchLabel={fixedStart ? undefined : t('plannerDepartureSearch')}/>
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
  const next = { ...prefs, catalog, age: '' as const }
  const removed: { field: string; id: string }[] = []
  for (const field of singleRefs) {
    const id = next[field]
    if (id && !ids.has(id)) {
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
  const requested = params.get('catalog') === 'verified'
  if (!runtime || places.length === 0) return <div className="shell page planner-page">
    <PageHead title={t('plan')}>{t('planIntro')}</PageHead>
    {runtimeError ? <Alert retry={reloadRuntime}>{t(runtimeError)}</Alert> : catalogError ? <Alert retry={reloadCatalog}>{t(catalogError)}</Alert> : <Load/>}
  </div>
  return <PlannerForm key={String(requested)} forceVerified={runtime.production || requested}/>
}

function PlannerForm({ forceVerified }: { forceVerified: boolean }) {
  const { t, catalogError, reloadCatalog, places, locale } = useApp()
  const nav = useNavigate()
  const [form, setForm] = useState(() => {
    const parsed = preferencesSchema.safeParse(readLocal('jeju.planPrefs', null))
    const prefs = parsed.success ? parsed.data : defaultPrefs()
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
  return <div className="shell page planner-page">
    <PageHead eyebrow={<Badge tone="green">{t('ruleEngine')}</Badge>} title={t('plan')}>{t('planIntro')}</PageHead>
    {catalogError && <Alert retry={reloadCatalog}>{t(catalogError)}</Alert>}
    <form className="card panel planner-form" noValidate onSubmit={async event => {
      event.preventDefault()
      if (loading) return
      const fields = event.currentTarget
      const length = dateSpan(p.start, p.end)
      if (!Number.isFinite(length) || length < 1 || length > 14) {
        setError('dates')
        fields.querySelector<HTMLInputElement>('input[type="date"]:not(:disabled)')?.focus()
        return
      }
      const invalid = fields.querySelector<HTMLInputElement>('input:invalid, select:invalid')
      if (invalid) {
        const section = invalid.closest('details')
        if (section) section.open = true
        setError('invalid')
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
      {removed.length > 0 && <Alert>{t('catalogRefsRemoved')} {removed.map(({ field, id }) => t(field) + ' · ' + name(id)).join(' / ')}</Alert>}
      <PreferencesFields value={p} change={setPrefs}/>
      <div className="form-actions planner-submit">
        <Alert>{error ? t(error) : ''}</Alert>
        <button className="button primary" disabled={loading}>{loading ? <Load small/> : <Sparkles size={17}/>}
          {t(loading ? 'generating' : 'generate')}{!loading && <Arrow/>}
        </button>
      </div>
    </form>
  </div>
}

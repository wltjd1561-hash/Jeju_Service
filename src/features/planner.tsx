import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, Compass, Route, Sparkles, Wallet } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { costTypes, dateSpan, defaultPrefs, modes, parties, preferencesSchema, regions, themes,
  type Place, type Preferences, type Trip, type Warning } from '../domain/model'
import { api, readLocal, writeLocal } from '../app/api'
import { useApp } from '../app/state'
import { Alert, Arrow, Badge, Check, Field, Load, PageHead, Pills, SearchBox, Select, placeName } from '../ui/common'
import { draftKey } from './trip-draft'

export function PlacePicker({ label, value, change, optional = true, choices }: {
  label: string; value: string | null; change: (id: string | null) => void; optional?: boolean; choices?: Place[]
}) {
  const { places, locale, t } = useApp()
  return <Select label={label} value={value ?? ''} empty={optional ? t('optional') : t('place')} onChange={id => change(id || null)}
    options={(choices ?? places).map(place => [place.id, placeName(place, locale)])}/>
}
export function MultiPlaces({ label, values, change, limit = 20, choices }: { label: string; values: string[]; change: (values: string[]) => void; limit?: number; choices?: Place[] }) {
  const { places, locale, t } = useApp()
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState(false)
  const results = (choices ?? places).filter(place => !values.includes(place.id) && Object.values(place.names).some(name => name.toLowerCase().includes(search.trim().toLowerCase())))
  return <details className="picker" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{label}{values.length ? ' · ' + values.length : ''}</summary>
    {expanded && <>
      <SearchBox label={label} placeholder={t('defaultPlaceSearch')} value={search} change={setSearch}/>
      <div className="pills">{values.map(id => <button className="pill" type="button" aria-pressed="true" key={id}
        onClick={() => change(values.filter(value => value !== id))}>{placeName(places.find(place => place.id === id), locale, id)} ×</button>)}</div>
      <div className="picker-results">{results.slice(0, 10).map(place => <button key={place.id} className="text-button" type="button" disabled={values.length >= limit}
        onClick={() => change([...values, place.id])}>{placeName(place, locale)} +</button>)}</div>
    </>}
  </details>
}
function toggle<T>(values: T[], value: T, limit: number): T[] {
  return values.includes(value) ? values.filter(item => item !== value) : values.length < limit ? [...values, value] : values
}
export function PreferencesFields({ step, value: p, change, fixedStart = false }: {
  step: number; value: Preferences; change: (p: Preferences) => void; fixedStart?: boolean
}) {
  const { t, places, runtime } = useApp()
  const catalog = runtime?.production ? 'verified' : p.catalog ?? 'demo'
  const choices = places.filter(place => place.state === catalog)
  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]) => change({ ...p, [key]: value })
  if (step === 0) return <div className="form-grid">
    <Field label={t('start')}><input type="date" required disabled={fixedStart} value={p.start} onChange={e => set('start', e.target.value)}/></Field>
    <Field label={t('end')}><input type="date" required min={p.start} value={p.end} onChange={e => set('end', e.target.value)}/></Field>
    <Select label={t('party')} value={p.party} options={parties} onChange={value => set('party', value as Preferences['party'])}/>
    <Field label={t('size')}><input type="number" required min={1} max={12} value={p.size || ''} onChange={e => set('size', Number(e.target.value))}/></Field>
    {!fixedStart && <Select label={t('catalogMode')} value={catalog} options={runtime?.production ? ['verified'] : ['demo', 'verified']}
      onChange={value => change({ ...p, catalog: value as Preferences['catalog'], age: '', required: [], visited: [], exclude: [], from: null, to: null, stay: null })}/>}
  </div>
  if (step === 1) return <div className="form-stack">
    <fieldset><legend>{t('interests')}</legend><Pills label={t('interests')} choices={themes} active={p.interests}
      toggle={tag => set('interests', toggle(p.interests, tag as Preferences['interests'][number], 5))}/></fieldset>
    <div className="form-grid"><Select label={t('region')} value={p.region} options={regions} empty={t('all')} onChange={value => set('region', value as Preferences['region'])}/>
      <Select label={t('pace')} options={['relaxed', 'balanced', 'active']} value={p.pace} onChange={value => set('pace', value as Preferences['pace'])}/></div>
    <MultiPlaces label={t('visited')} choices={choices} values={p.visited} change={values => set('visited', values)}/>
    <MultiPlaces label={t('exclude')} choices={choices} values={p.exclude} change={values => set('exclude', values)}/>
  </div>
  if (step === 2) return <div className="form-grid">
    <Select label={t('mode')} options={modes} value={p.mode} onChange={value => set('mode', value as Preferences['mode'])}/>
    {p.mode === 'car' && <Select label={t('driving')} options={['beginner', 'regular', 'experienced']} value={p.driving} onChange={value => set('driving', value as Preferences['driving'])}/>}
    <PlacePicker label={t('from')} choices={choices} value={p.from} change={value => set('from', value)}/>
    <PlacePicker label={t('to')} choices={choices} value={p.to} change={value => set('to', value)}/>
    <PlacePicker label={t('stay')} choices={choices} value={p.stay} change={value => set('stay', value)}/>
    <Field label={t('deadline')}><input type="time" required value={p.deadline} onChange={e => set('deadline', e.target.value)}/></Field>
  </div>
  return <div className="form-stack">
    <div className="form-grid">
      <Field label={t('budget')}><input type="number" min="0" max="100000000" placeholder={t('optional')} value={p.budget ?? ''} onChange={e => set('budget', e.target.value === '' ? null : Number(e.target.value))}/></Field>
      <Select label={t('person')} options={['group', 'person']} value={p.budgetScope} onChange={value => set('budgetScope', value as Preferences['budgetScope'])}/>
    </div>
    <fieldset><legend>{t('costScope')}</legend><Pills label={t('costScope')} choices={costTypes} active={p.include}
      toggle={key => set('include', toggle(p.include, key as Preferences['include'][number], 4))}/></fieldset>
    {p.include.includes('other') && <Field label={t('extra')}><input type="number" min={0} max={100000000} value={p.extra} onChange={e => set('extra', Number(e.target.value))}/></Field>}
    <MultiPlaces label={t('required')} choices={choices} values={p.required} change={values => set('required', values)}/>
    <Check label={t('breaks')} checked={p.breaks} onChange={value => set('breaks', value)}/>
    <Check label={t('consent')} checked={p.consent} onChange={value => set('consent', value)}/>
  </div>
}
const sections = [
  ['basic', CalendarDays], ['preferences', Compass], ['transportation', Route], ['budgetConfirm', Wallet],
] as const
export default function Planner() {
  const { t, catalogError, reloadCatalog, runtime } = useApp()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const requested = params.get('catalog') === 'verified'
  const [p, setPrefs] = useState<Preferences>(() => {
    const parsed = preferencesSchema.safeParse(readLocal('jeju.planPrefs', null))
    const prefs = parsed.success ? parsed.data : defaultPrefs()
    return requested && prefs.catalog !== 'verified' ? { ...prefs, catalog: 'verified', required: [], exclude: [], visited: [], from: null, to: null, stay: null } : { ...prefs, age: '' }
  })
  const [step, setStep] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => writeLocal('jeju.planPrefs', p), [p])
  return <div className="shell page">
    <PageHead eyebrow={<Badge tone="green">{t('ruleEngine')}</Badge>} title={t('plan')}>{t('planIntro')}</PageHead>
    {catalogError && <Alert retry={reloadCatalog}>{t(catalogError)}</Alert>}
    <div className="planner-layout">
      <ol className="steps">{sections.map(([label, Icon], index) => <li key={label}>
        <button type="button" className={step === index ? 'current' : ''} aria-current={step === index ? 'step' : undefined}
          onClick={() => setStep(index)} disabled={index > step}><span><Icon size={19}/></span><strong>{t(label)}</strong></button>
      </li>)}</ol>
      <form className="card panel planner-form" onSubmit={async event => {
        event.preventDefault()
        const length = dateSpan(p.start, p.end)
        if (!Number.isFinite(length) || length < 1 || length > 14) { setError('dates'); setStep(0); return }
        setError('')
        if (step < 3) { setStep(step + 1); return }
        if (!preferencesSchema.safeParse(p).success) { setError('invalid'); return }
        setLoading(true)
        try {
          const key = crypto.randomUUID()
          const output = await api<{ trip: Trip; warnings: Warning[] }>('/plans/generate', 'POST', { prefs: runtime?.production && p.catalog !== 'verified' ? { ...p, catalog: 'verified', from: null, to: null, stay: null, required: [], exclude: [], visited: [] } : p, title: t('defaultTitle'), key })
          writeLocal(draftKey, output.trip)
          nav('/trips/new?draft=1', { state: { warnings: output.warnings, draft: output.trip } })
        } catch (error) {
          setError((error as { code: string }).code)
        } finally { setLoading(false) }
      }}>
        <div className="form-title"><span className="step-count">{String(step + 1).padStart(2, '0')} / 04</span><h2>{t(sections[step][0])}</h2></div>
        <Alert>{error ? t(error) : ''}</Alert>
        <PreferencesFields step={step} value={p} change={setPrefs}/>
        <div className="form-actions">
          {step > 0 && <button className="button secondary" type="button" onClick={() => setStep(step - 1)}><ArrowLeft size={17}/>{t('previous')}</button>}
          <button className="button primary" disabled={loading}>{loading ? <Load small/> : step === 3 ? <Sparkles size={17}/> : null}
            {t(loading ? 'generating' : step === 3 ? 'generate' : 'next')}{!loading && <Arrow/>}
          </button>
        </div>
      </form>
    </div>
  </div>
}

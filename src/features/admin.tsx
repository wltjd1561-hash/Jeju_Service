import { ArrivalsOverview } from './arrivals'
import { useState, type FormEvent } from 'react'
import { Activity, ChartColumn, Database, Flag, MapPin, Plus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, useRemote } from '../app/api'
import { annualAdmissionsSeries, historicalAdmissionsSeries } from '../domain/evidence'
import { useApp } from '../app/state'
import { localDate, modes, parties, regions, themes, type Place, type TourismStat } from '../domain/model'
import { Alert, Badge, Check, Empty, Field, Load, LocalDate, Modal, PageHead, Pills, RemoteBlock, Select, placeName } from '../ui/common'

type Sample = { n: number; value: number | null }
type Group = { key: string; n: number | null }
type Metrics = {
  official: TourismStat[]; totals: Record<'trips' | 'posts' | 'reviews' | 'likes' | 'imports' | 'generated' | 'proposals', number>
    & Record<'satisfaction' | 'saved' | 'applied' | 'imported', Sample>;
  groups: Record<string, Group[]>; quality: Record<string, Sample>; algorithm: string; weights: Record<string, number>; generatedAt: string;
}
type Report = { id: string; post: string; reason: string; state: string; created: string; resolution: string | null; title: string; hidden: number }
type Source = { id: string; agency: string; url: string; license: string; notes: string; updated: string }
type Audit = { id: string; action: string; target: string; created: string }

const views = [['metrics', ChartColumn], ['moderation', Flag], ['catalog', MapPin], ['adminSources', Database], ['audit', Activity]] as const
export default function Admin() {
  const { user, t, sessionLoading, runtime } = useApp()
  const [params, setParams] = useSearchParams()
  const view = params.get('view') ?? 'metrics'
  return <div className="shell page">
    <PageHead eyebrow={<Badge tone="amber">{t(runtime?.production ? 'productionMode' : 'demoMode')}</Badge>} title={t('admin')}>{t(runtime?.production ? 'platformLive' : 'adminIntro')}</PageHead>
    {sessionLoading ? <Load/> : !user ? <Empty action={<Link className="button primary" to="/login" state={{ back: '/admin' }}>{t('login')}</Link>}>{t('loginToContinue')}</Empty>
      : user.role !== 'admin' ? <Alert>{t('forbidden')}</Alert> : <>
      <div className="tabs admin-tabs" role="group" aria-label={t('admin')}>{views.map(([key, Icon]) =>
        <button className="pill" key={key} aria-pressed={view === key} onClick={() => setParams({ view: key })}><Icon size={16}/>{t(key)}</button>)}</div>
      {view === 'moderation' ? <Moderation/> : view === 'catalog' ? <Catalog/> : view === 'adminSources' ? <Sources/> : view === 'audit' ? <AuditTrail/> : <Analytics/>}
    </>}
  </div>
}
function Analytics() {
  const { t, locale, runtime } = useApp()
  const platform = runtime?.production ? 'platformLive' : 'platform'
  const [filter, setFilter] = useState({ region: '', party: '', mode: 'demo', start: '', end: '', source: '' })
  const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value)).toString()
  const data = useRemote<Metrics>('/admin/analytics?' + query)
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const display = (sample: Sample, percent = false) => sample.value === null ? '—' : nf.format(sample.value * (percent ? 100 : 1)) + (percent ? '%' : '')
  const labels: [keyof Metrics['totals'], string][] = [['trips', 'trips'], ['posts', 'community'], ['reviews', 'review'],
    ['likes', 'likes'], ['imports', 'imports'], ['generated', 'generated'], ['proposals', 'proposals'],
    ['satisfaction', 'satisfaction'], ['saved', 'savedRate'], ['applied', 'appliedRate'], ['imported', 'importRate']]
  const groupLabels = { regions: 'region', parties: 'party', modes: 'mode', themes: 'theme', lengths: 'lengths' }
  const qualityLabels: Record<string, string> = { convenience: 'convenience', driving: 'drivingDifficulty', pace: 'ease',
    reviewMinutes: 'actual', plannedMinutes: 'travel', distance: 'distance' }
  return <>
    <div className="card filter-box">
      <div className="filter-row">
        <Field label={t('start')}><input type="date" value={filter.start} max={filter.end || undefined} onChange={e => setFilter({ ...filter, start: e.target.value })}/></Field>
        <Field label={t('end')}><input type="date" value={filter.end} min={filter.start || undefined} onChange={e => setFilter({ ...filter, end: e.target.value })}/></Field>
        <Select label={t('region')} options={regions} empty={t('all')} value={filter.region} onChange={region => setFilter({ ...filter, region })}/>
        <Select label={t('party')} options={parties} empty={t('all')} value={filter.party} onChange={party => setFilter({ ...filter, party })}/>
        <Select label={t('sources')} options={[[ 'demo', t(platform)], ['official', t('reference')]]} value={filter.mode} onChange={mode => setFilter({ ...filter, mode })}/>
        {filter.mode === 'official' && <Field label={t('agency')}><input value={filter.source} maxLength={150} onChange={e => setFilter({ ...filter, source: e.target.value })}/></Field>}
        <button className="button secondary" onClick={data.refresh}>{t('refresh')}</button>
      </div>
    </div>
    <RemoteBlock remote={data}>{metrics => <>
      <div className="results-bar"><strong>{t(filter.mode === 'demo' ? platform : 'reference')}</strong><span className="muted">{t('dateRange')} {filter.start || '—'} ~ {filter.end || '—'}</span></div>
      {filter.mode === 'demo' ? <>
        <p className="muted">{t('verifiedOnly')} · {t('updated')} <LocalDate value={metrics.generatedAt}/></p>
        <div className="metrics-grid">{labels.map(([key, label]) => {
          const metric = metrics.totals[key]
          return <article className="card metric" key={key}><h3>{t(label)}</h3><strong>{typeof metric === 'number' ? nf.format(metric) : display(metric, key === 'saved' || key === 'applied' || key === 'imported')}</strong>
            <small>{typeof metric === 'number' ? t(platform) : t('sample') + ' ' + metric.n + (metric.value === null ? ' · ' + t('sampleLow') : '')}</small>
            {key === 'imported' && <small>{t('viewDenominator')}</small>}</article>
        })}</div>
        <div className="grid two dashboard-columns">
          {Object.entries(metrics.groups).map(([key, groups]) =>
            <section className="card panel" key={key}><h3>{t(groupLabels[key as keyof typeof groupLabels])}</h3>
              {groups.length ? <MetricBars groups={groups} unit={key === 'lengths' ? t('days') : ''}/> : <p className="muted">{t('sampleLow')}</p>}
              <p className="muted">{t('generated')} · {t('sample')} {metrics.totals.generated}</p>
            </section>)}
          <section className="card panel"><h3>{t('quality')}</h3><table><thead><tr><th>{t('metrics')}</th><th>{t('value')}</th><th>{t('sample')}</th></tr></thead>
            <tbody>{Object.entries(metrics.quality).map(([key, sample]) => <tr key={key}><td>{t(qualityLabels[key] ?? key)}</td><td>{display(sample)}
              {sample.value !== null && (key === 'distance' ? ' km' : key.endsWith('Minutes') ? ' ' + t('minute') : '/5')}</td><td>{sample.n}</td></tr>)}</tbody></table></section>
        </div>
        <div className="grid two dashboard-columns"><section className="card panel"><h3>{t('insight')}</h3>
          <p>{t('insightExample')}</p></section>
          <section className="card panel"><h3>{t('algoVersion')}</h3><Badge tone="green">{metrics.algorithm}</Badge>
            <dl className="facts">{Object.entries(metrics.weights).map(([key, value]) => <div key={key}><dt>{t(key)}</dt><dd>{value}</dd></div>)}</dl>
            <p className="muted">{t('reviewSignal')}</p></section></div>
        <RecommendationTrace/>
      </> : <><section className="home-data"><ArrivalsOverview/></section><OfficialStats rows={metrics.official}/></>}
    </>}</RemoteBlock>
  </>
}
function OfficialStats({ rows }: { rows: TourismStat[] }) {
  const { t, locale, places } = useApp()
  const series = rows.filter(row => row.metric === 'siteAdmissions' && (row.series === historicalAdmissionsSeries || row.series === annualAdmissionsSeries) && row.unit === '명')
  const years = [...new Set(series.map(row => row.start.slice(0, 4)))].sort().reverse()
  const [chosenYear, setYear] = useState('')
  const [audience, setAudience] = useState('domestic')
  const year = years.includes(chosenYear) ? chosenYear : years[0]
  const yearRows = series.filter(row => row.start.startsWith(year ?? '') && row.audience === audience && row.value !== null)
  const name = (row: TourismStat) => placeName(places.find(place => place.id === row.placeId), locale, row.placeId ?? t(row.metric))
  const [place, setPlace] = useState('')
  const active = yearRows.find(row => row.placeId === place) ?? yearRows[0]
  const trends = active ? series.filter(row => row.placeId === active.placeId && row.audience === audience)
    .map(row => ({ key: row.start.slice(0, 4), n: row.value })).sort((a, b) => a.key.localeCompare(b.key)) : []
  const groups = regions.flatMap(region => {
    const group = yearRows.filter(row => row.region === region)
    return group.length ? [{ key: region, n: group.reduce((sum, row) => sum + (row.value ?? 0), 0) }] : []
  })
  return <>
    <div className="official-status">{['spendingStatus', 'movementStatus', 'demandStatus', 'purposesStatus'].map(key =>
      <Badge key={key}>{t(key)} · {t('unconnected')}</Badge>)}</div>
    {!series.length ? <Empty>{t('unconnected')}</Empty> : <section className="card panel official-panels">
      <Badge tone="green">{t('verifiedOfficial')}</Badge><h3>{t('historicAdmissions')}</h3><p className="muted">{t('officialScope')}</p>
      <div className="filter-row">
        <Select label={t('officialYear')} value={year ?? ''} options={years} onChange={setYear}/>
        <Select label={t('visitorsType')} value={audience} options={['domestic', 'international']} onChange={value => { setAudience(value); setPlace('') }}/>
        <Select label={t('place')} value={active?.placeId ?? ''} options={yearRows.flatMap(row => row.placeId ? [[row.placeId, name(row)] as [string, string]] : [])} onChange={setPlace}/>
      </div>
      <div className="grid two dashboard-columns">
        <section><h3>{t('region')} · {year}</h3><MetricBars groups={groups} unit={t('people')} measure="siteAdmissions"/>
          <p className="muted">{t('officialCoverage')} {yearRows.length}</p></section>
        <section><h3>{active ? name(active) : t('unconnected')}</h3>
          <MetricBars groups={trends} unit={t('people')} measure="siteAdmissions"/></section>
      </div>
      {active && <p className="muted">{active.agency} · {t('updated')} {active.observed} · <a className="text-link" href={active.source} rel="noreferrer" target="_blank">{t('recordSource')}</a></p>}
    </section>}
    {rows.length > 0 && <details className="card panel table-wrap"><summary>{t('verifiedOfficial')} · {rows.length}</summary><table><thead>
      <tr><th>{t('agency')}</th><th>{t('metrics')}</th><th>{t('value')}</th><th>{t('dateRange')}</th><th>{t('updated')}</th><th>{t('sources')}</th></tr></thead>
      <tbody>{(series.length ? yearRows : rows).map(row => <tr key={row.id}><td>{row.agency}</td>
        <td>{name(row)} · {t(row.region)}<br/>{t(row.metric)}</td><td>{row.value?.toLocaleString(locale) ?? '—'} {row.unit === '명' ? t('people') : row.unit}</td>
        <td>{row.start} ~ {row.end}</td><td>{row.observed}</td><td><a href={row.source} target="_blank" rel="noreferrer">{row.license}</a></td></tr>)}</tbody></table></details>}
  </>
}
type Trace = { algorithm: string; score: number; reviewChange: number; officialChange: number; reviews?: number;
  official?: { year: number; visits: number; source: string };
  weights: Record<string, number>; signals: Record<string, number> }
function RecommendationTrace() {
  const { t, locale, places } = useApp()
  const [id, setId] = useState('')
  const [mode, setMode] = useState('car')
  const [party, setParty] = useState('couple')
  const active = id || places.find(place => place.state === 'verified' && place.names.ko === '성산일출봉')?.id || places[0]?.id
  const data = useRemote<Trace>(active ? '/admin/recommendation?' + new URLSearchParams({ place: active, mode, party }) : null)
  const decimal = (value: number) => (value * 100).toFixed(1)
  return <section className="card panel official-panels">
    <h3>{t('recommendTrace')}</h3>
    <div className="filter-row">
      <Select label={t('place')} value={active ?? ''} options={places.map(place => [place.id, placeName(place, locale) + ' · ' + t(place.state)])} onChange={setId}/>
      <Select label={t('mode')} value={mode} options={modes} onChange={setMode}/>
      <Select label={t('party')} value={party} options={parties} onChange={setParty}/>
    </div>
    <RemoteBlock remote={data}>{trace => <>
      <div className="results-bar"><strong>{t('rawScore')} {decimal(trace.score)} / 100</strong><Badge tone="green">{trace.algorithm}</Badge></div>
      <div className="grid two">
        <div className="notice">{t('reviewImpact')}: {trace.reviews ? decimal(trace.reviewChange) + ' pt · ' + t('sample') + ' ' + trace.reviews : t('sampleProtected')}</div>
        <div className="notice">{t('officialImpact')}: {trace.official ? <a className="text-link" href={trace.official.source} target="_blank" rel="noreferrer">{decimal(trace.officialChange)} pt · {trace.official.year} · {trace.official.visits.toLocaleString(locale)} {t('people')}</a> : t('unconnected')}</div>
      </div>
      <table><thead><tr><th>{t('metrics')}</th><th>{t('ruleWeights')}</th><th>{t('value')}</th></tr></thead><tbody>
        {Object.entries(trace.weights).map(([key, value]) => <tr key={key}><td>{t(key === 'official' ? 'verifiedOfficial' : key)}</td>
          <td>{value}</td><td>{trace.signals[key] === undefined ? '—' : decimal(trace.signals[key]) + '%'}</td></tr>)}
      </tbody></table>
    </>}</RemoteBlock>
  </section>
}
function MetricBars({ groups, unit, measure = 'sample' }: { groups: Group[]; unit: string; measure?: string }) {
  const { t } = useApp()
  const max = Math.max(1, ...groups.map(row => row.n ?? 0))
  return <table className="metric-bars"><thead><tr><th>{t('metrics')}</th><th>{t(measure)}</th></tr></thead><tbody>
    {groups.map(group => <tr key={group.key}><th scope="row">{t(group.key)} {unit}</th><td>
      <span className="bar-track" aria-hidden="true"><span style={{ width: (group.n ?? 0) / max * 100 + '%' }}/></span>{group.n?.toLocaleString() ?? '—'}
    </td></tr>)}
  </tbody></table>
}

function Moderation() {
  const { t, notify } = useApp()
  const data = useRemote<Report[]>('/admin/reports')
  const [report, setReport] = useState<Report | null>(null)
  const [reason, setReason] = useState('')
  const [choice, setChoice] = useState('hide')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <>
    <RemoteBlock remote={data}>{items => items.length ? <div className="stack">{items.map(item => <article className="card panel moderation-row" key={item.id}>
      <div><h3>{item.title}</h3><p>{t(item.reason)} · <LocalDate value={item.created}/> · {t(item.hidden ? 'hide' : 'available')}</p>
        {item.resolution && <p>{item.resolution}</p>}</div>
      <button className="button secondary" onClick={() => { setReport(item); setReason(''); setError(''); setChoice(item.hidden ? 'restore' : 'hide') }}>{t('edit')}</button>
    </article>)}</div> : <Empty>{t('noResults')}</Empty>}</RemoteBlock>
    {report && <Modal title={t('moderation')} onClose={() => setReport(null)}><Alert>{error ? t(error) : ''}</Alert>
      <form className="form-stack" onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError('')
        try {
          await api('/admin/reports/' + report.id, 'PATCH', { action: choice, reason })
          notify(t('success')); setReport(null); data.refresh()
        } catch (error) { setError((error as { code: string }).code) }
        finally { setBusy(false) }
      }}><Select label={t('moderation')} value={choice} onChange={setChoice} options={[[ 'hide', t('hide')], ['restore', t('unhide')], ['dismiss', t('dismiss')]]}/>
        <Field label={t('resolutionReason')}><textarea value={reason} required maxLength={240} onChange={e => setReason(e.target.value)}/></Field>
        <div className="form-actions"><button className="button primary" disabled={busy}>{t('save')}</button></div></form>
    </Modal>}
  </>
}

const emptyPlace = (production: boolean): Place => ({ id: 'place-' + crypto.randomUUID(), names: { ko: '', en: '', ja: '' }, region: 'east', tags: ['nature'],
  category: 'landmark', setting: 'outdoor', lat: 33.45, lng: 126.55, minutes: 45, price: null, island: false,
  hidden: false, hours: null, source: 'https://www.visitjeju.net', state: production ? 'verified' : 'demo', updated: localDate(), address: null, season: null, parking: null, charging: null, accessible: null })

function Catalog() {
  const { t, locale, notify, reloadCatalog, runtime } = useApp()
  const places = useRemote<Place[]>('/admin/places')
  const [current, setCurrent] = useState<Place | null>(null)
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!current) return
    setWorking(true); setError('')
    try {
      await api('/admin/places/' + current.id, 'PUT', { ...current, updated: localDate() })
      setCurrent(null); notify(t('success')); places.refresh(); reloadCatalog()
    } catch (error) { setError((error as { code: string }).code) }
    finally { setWorking(false) }
  }
  return <><div className="card filter-box filter-row">
    <Field label={t('search')}><input type="search" value={q} onChange={e => setQ(e.target.value)}/></Field>
    <button className="button primary" onClick={() => { setCurrent(emptyPlace(Boolean(runtime?.production))); setError('') }}><Plus size={16}/>{t('addPlace')}</button>
  </div>
    <RemoteBlock remote={places}>{items => <div className="card panel table-wrap"><table><thead><tr><th>{t('place')}</th><th>{t('region')}</th><th>{t('sources')}</th><th>{t('edit')}</th></tr></thead>
      <tbody>{items.filter(item => Object.values(item.names).some(name => name.toLowerCase().includes(q.trim().toLowerCase())))
        .map(place => <tr key={place.id}><td>{placeName(place, locale)} {place.hidden && <Badge>{t('hide')}</Badge>}</td>
          <td>{t(place.region)}</td><td>{t(place.state)}</td><td>{(place.state === 'demo' || runtime?.production) && <button className="button secondary small"
            onClick={() => { setCurrent(place); setError('') }}>{t('edit')}</button>}</td></tr>)}</tbody></table></div>}</RemoteBlock>
    {current && <Modal title={t('catalog')} onClose={() => setCurrent(null)}>
      <Alert>{error ? t(error) : ''}</Alert>
      <form className="form-stack" onSubmit={submit}>
        <div className="form-grid">
          {(['ko', 'en', 'ja'] as const).map((key, index) => <Field label={t('name') + ' · ' + ['한국어', 'English', '日本語'][index]} key={key}>
            <input required={key === 'ko'} maxLength={300} value={current.names[key]} onChange={e => setCurrent({ ...current, names: { ...current.names, [key]: e.target.value } })}/></Field>)}
          <Select label={t('region')} value={current.region} options={regions} onChange={region => setCurrent({ ...current, region: region as Place['region'] })}/>
          <Select label={t('setting')} value={current.setting} options={['indoor', 'outdoor', 'mixed']} onChange={setting => setCurrent({ ...current, setting: setting as Place['setting'] })}/>
          <Select label={t('place')} value={current.category} options={['landmark', 'beach', 'museum', 'market', 'cafe', 'restaurant', 'experience']}
            onChange={category => setCurrent({ ...current, category: category as Place['category'] })}/>
          <Field label="WGS84 latitude"><input type="number" step="any" min={33} max={34} value={current.lat} onChange={e => setCurrent({ ...current, lat: Number(e.target.value) })}/></Field>
          <Field label="WGS84 longitude"><input type="number" step="any" min={125} max={128} value={current.lng} onChange={e => setCurrent({ ...current, lng: Number(e.target.value) })}/></Field>
          <Field label={t('admission')}><input type="number" min={0} max={1000000} value={current.price ?? ''} onChange={e => setCurrent({ ...current, price: e.target.value ? Number(e.target.value) : null })}/></Field>
          <Field label={t('visitMinutes')}><input type="number" min={15} max={240} value={current.minutes} onChange={e => setCurrent({ ...current, minutes: Number(e.target.value) })}/></Field>
          <Field label={t('sources')} className="full"><input type="url" required value={current.source} onChange={e => setCurrent({ ...current, source: e.target.value })}/></Field>
          {current.state === 'verified' && <Field label={t('dataRights')} className="full"><input required maxLength={200}
            value={current.rights ?? ''} onChange={e => setCurrent({ ...current, rights: e.target.value })}/></Field>}
        </div>
        <Pills label={t('theme')} choices={themes} active={current.tags} toggle={key => {
          const tag = key as Place['tags'][number]
          setCurrent({ ...current, tags: current.tags.includes(tag) ? current.tags.filter(old => old !== tag) : [...current.tags, tag] })
        }}/>
        <Check label={t('hide')} checked={current.hidden} onChange={hidden => setCurrent({ ...current, hidden })}/>
        <button className="button primary" disabled={working}>{t('save')}</button>
      </form>
    </Modal>}
  </>
}
type ProviderCheck = {
  state: 'unknown' | 'cached' | 'live'; at: string | null; source: string; reason?: string;
  data: { observed?: string; temperature?: number | null; wind?: number | null; km?: number; minutes?: number } | null
}
function ProviderStatus() {
  const { t, locale } = useApp()
  const status = useRemote<{ weather: boolean; directions: boolean }>('/admin/providers')
  const places = useRemote<Place[]>('/admin/places')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [nx, setX] = useState(53)
  const [ny, setY] = useState(38)
  const [output, setOutput] = useState<ProviderCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const verified = (places.data ?? []).filter(item => item.state === 'verified' && !item.hidden)
  const options = verified.map(item => [item.id, placeName(item, locale)] as [string, string])
  const timestamp = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date(value))
  async function check(type: 'car' | 'weather') {
    setBusy(true); setError(''); setOutput(null)
    try { setOutput(await api<ProviderCheck>('/admin/providers/' + type, 'POST', type === 'car' ? { from, to } : { nx, ny })) }
    catch (error) { setError((error as { code: string }).code) }
    finally { setBusy(false) }
  }
  return <section className="card panel provider-status">
    <h3>{t('apiStatus')}</h3><p className="muted">{t('sourceUpcoming')}</p>
    <Alert>{error ? t(error) : ''}</Alert>
    <RemoteBlock remote={status}>{flags => <div className="form-stack">
      <div className="actions"><strong>{t('weather')}</strong><Badge>{t(flags.weather ? 'configured' : 'unconnected')}</Badge>
        <strong>{t('travel')}</strong><Badge>{t(flags.directions ? 'configured' : 'unconnected')}</Badge></div>
      {flags.weather && <form className="filter-row" onSubmit={e => { e.preventDefault(); void check('weather') }}>
        <Field label="KMA nx"><input type="number" min={40} max={80} value={nx} onChange={e => setX(Number(e.target.value))}/></Field>
        <Field label="KMA ny"><input type="number" min={15} max={60} value={ny} onChange={e => setY(Number(e.target.value))}/></Field>
        <button className="button secondary" disabled={busy}>{t('weather')} · {t('providersCheck')}</button>
      </form>}
      {flags.directions && <form className="filter-row" onSubmit={e => { e.preventDefault(); void check('car') }}>
        <Select label={t('from')} value={from} options={options} empty={t('verified')} onChange={setFrom}/>
        <Select label={t('to')} value={to} options={options} empty={t('verified')} onChange={setTo}/>
        <button className="button secondary" disabled={busy || !from || !to}>{t('travel')} · {t('providersCheck')}</button>
      </form>}
    </div>}</RemoteBlock>
    {output && <div className="notice"><div><Badge>{t(output.state)}</Badge>
      {output.at && <p>{t('updated')} {timestamp(output.at)} KST</p>}
      {output.data?.observed && <p>{t('observed')} {timestamp(output.data.observed)} KST</p>}
      {output.data?.temperature != null && <p>{t('temperature')} {output.data.temperature} °C</p>}
      {output.data?.wind != null && <p>{t('wind')} {output.data.wind} m/s</p>}
      {output.data?.km != null && <p>{output.data.km} km · {output.data.minutes} {t('minute')}</p>}
      {output.reason && <p>{t(['unsupported', 'stale', 'unconfigured'].includes(output.reason) ? 'unknown' : output.reason)}</p>}
      <a className="text-link" href={output.source} target="_blank" rel="noreferrer">{t('official')}</a>
    </div></div>}
  </section>
}
function Sources() {
  const { t, notify } = useApp()
  const data = useRemote<Source[]>('/admin/sources')
  const [current, setCurrent] = useState<Source | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <><ProviderStatus/><button className="button primary" onClick={() => {
    setError(''); setCurrent({ id: crypto.randomUUID(), agency: '', url: 'https://', license: '', notes: '', updated: '' })
  }}><Plus size={17}/>{t('sources')}</button>
    <RemoteBlock remote={data}>{items => <div className="stack">{items.filter(item => item.agency).map(item => <article className="card panel moderation-row" key={item.id}>
      <div><a className="text-link" href={item.url} target="_blank" rel="noreferrer">{item.agency}</a><p>{item.license} · {item.notes}</p></div>
      <button className="button secondary" onClick={() => { setCurrent(item); setError('') }}>{t('edit')}</button>
    </article>)}</div>}</RemoteBlock>
    {current && <Modal title={t('adminSources')} onClose={() => setCurrent(null)}>
      <Alert>{error ? t(error) : ''}</Alert>
      <form className="form-stack" onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError('')
        try {
          await api('/admin/sources/' + current.id, 'PUT', current)
          notify(t('success')); setCurrent(null); data.refresh()
        } catch (error) { setError((error as { code: string }).code) }
        finally { setBusy(false) }
      }}>
        <Field label={t('agency')}><input required maxLength={100} value={current.agency} onChange={e => setCurrent({ ...current, agency: e.target.value })}/></Field>
        <Field label={t('sources')}><input type="url" required value={current.url} onChange={e => setCurrent({ ...current, url: e.target.value })}/></Field>
        <Field label={t('license')}><input required maxLength={200} value={current.license} onChange={e => setCurrent({ ...current, license: e.target.value })}/></Field>
        <Field label={t('notes')}><textarea maxLength={300} value={current.notes} onChange={e => setCurrent({ ...current, notes: e.target.value })}/></Field>
        <button className="button primary" disabled={busy}>{t('save')}</button>
      </form>
    </Modal>}
  </>
}
function AuditTrail() {
  const { t } = useApp()
  const data = useRemote<Audit[]>('/admin/audit')
  return <RemoteBlock remote={data}>{items => items.length ? <div className="card table-wrap panel"><table>
    <thead><tr><th>{t('audit')}</th><th>ID</th><th>{t('updated')}</th></tr></thead>
    <tbody>{items.map(item => <tr key={item.id}><td>{item.action}</td><td>{item.target}</td><td><LocalDate value={item.created}/></td></tr>)}</tbody>
  </table></div> : <Empty>{t('noResults')}</Empty>}</RemoteBlock>
}

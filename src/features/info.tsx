import { ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import { credits, officialSources, photoSource } from '../app/credits'
import { useRemote } from '../app/api'
import { arrivalCadences, arrivalSources, type TourismArrivals } from '../domain/arrivals'
import { annualAdmissionsSource, annualAdmissionsUpdated } from '../domain/evidence'
import { useApp } from '../app/state'
import { PageHead, photo } from '../ui/common'

export default function Info({ page }: { page: 'about' | 'sources' | 'privacy' | 'terms' }) {
  const { t, runtime } = useApp()
  return <div className="shell page">
    <PageHead title={t(page)} eyebrow="JEJU:ON">{t(page === 'sources' ? 'sourceScope2' : 'prototype')}</PageHead>
    {page === 'sources' ? <>
      <section className="card panel">
        <p>{t('sourcePlaceScope')}</p>
        <p>{t('sourceRouteScope')}</p>
        <SourceTable/>
      </section>
      <section className="home-section"><h2>{t('photoCredits')}</h2><div className="grid three">
        {credits.map(item => <article className="card credit-card" key={item.key}><img src={photo(item.key)} alt="" loading="lazy"/>
          <div className="card-body"><h3><a href={photoSource(item.file)} target="_blank" rel="noreferrer">{item.title}</a></h3><p>{item.author}</p>
            <a className="text-link" href={'https://creativecommons.org/licenses/by-sa/' + item.version + '/'}>CC BY-SA {item.version}<ExternalLink size={14}/></a>
            <p className="muted">WebP · resized</p></div></article>)}
      </div></section>
    </> : <article className="card panel narrow readable"><h2>{t(page)}</h2><p>{t(page === 'privacy' && runtime?.production ? 'productionPrivacy' : page + 'Copy')}</p><div className="actions">
      <Link className="text-link" to="/sources">{t('sources')}</Link>
      {page === 'privacy' && <Link className="text-link" to="/account">{t('account')}</Link>}
    </div></article>}
  </div>
}

function SourceTable() {
  const { t, runtime, runtimeError } = useApp()
  const { data, error, loading } = useRemote<TourismArrivals>('/tourism/arrivals')
  const connections = {
    map: Boolean(runtime?.mapKey), directions: runtime?.directions, forecasts: runtime?.forecasts,
    anchorSearch: runtime?.anchorSearch === 'kakao', visitJeju: runtime?.visitJeju, tourApiFees: runtime?.tourApiFees,
  }
  const status = (kind: typeof officialSources[number][3]) => {
    if (!(kind === 'map' || kind === 'directions' || kind === 'forecasts' || kind === 'anchorSearch' || kind === 'visitJeju' || kind === 'tourApiFees')) return t(kind)
    if (!runtime) return t(runtimeError ? 'unknown' : 'loading')
    if (kind === 'tourApiFees') return t(connections[kind] ? 'tourApiFeeConfigured' : 'sourceSample')
    if (!connections[kind]) return t('unconnected')
    if (kind === 'visitJeju') return t('visitJejuConfigured')
    return t(kind === 'forecasts' ? 'sourceForecastConfigured' : kind === 'directions' ? 'sourceRoadConfigured' : 'sourceOn')
  }
  return <div className="table-wrap"><table>
    <thead><tr><th>{t('sources')}</th><th>{t('metrics')}</th><th>{t('linkStatus')}</th></tr></thead>
    <tbody>
      {officialSources.map(([name, url, type, kind]) => <tr key={url}>
        <td><a className="text-link" href={url} target="_blank" rel="noreferrer">{name}<ExternalLink size={14}/></a></td>
        <td>{t(type === 'statistics' ? 'tourism' : type === 'route' ? 'travel' : type === 'catalog' ? 'place' : type)}</td>
        <td>{status(kind)}</td>
      </tr>)}
      {arrivalCadences.map(cadence => {
        const series = data?.[cadence]
        const period = series?.rows.at(-1)?.period
        const label = cadence === 'daily' ? 'arrivalDaily' : 'arrivalMonthly'
        return <tr key={cadence}>
          <td><a className="text-link" href={series?.source ?? arrivalSources[cadence]} target="_blank" rel="noreferrer">
            {t('arrivalAttribution')}<ExternalLink size={14}/></a></td>
          <td>{t(label)}{period && <> · <time dateTime={period}>{period}</time></>}</td>
          <td>{error ? t('arrivalReadFailed') : loading && !series ? t('loading') : <>
            {series?.method && <>{t(series.method === 'csv' ? 'arrivalCsv' : 'arrivalSnapshot')} · </>}
            {t('arrivalStatus_' + (series?.state ?? 'unavailable'))}
          </>}</td>
        </tr>
      })}
      <tr><td><a className="text-link" href={annualAdmissionsSource} target="_blank" rel="noreferrer">{t('siteAdmissions')}<ExternalLink size={14}/></a></td>
        <td>2025 · {t('updated')} {annualAdmissionsUpdated}</td><td>{t('verifiedOfficial')}</td></tr>
      <tr><td><a className="text-link" href="https://www.data.go.kr/data/15084198/fileData.do" target="_blank" rel="noreferrer">{t('siteAdmissions')}<ExternalLink size={14}/></a></td>
        <td>2010–2019 · {t('updated')} 2021-06-30</td><td>{t('verifiedOfficial')}</td></tr>
      <tr><td><a className="text-link" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors<ExternalLink size={14}/></a></td>
        <td>ODbL 1.0 · {t('place')}</td><td>{t('verified')}</td></tr>
    </tbody>
  </table></div>
}

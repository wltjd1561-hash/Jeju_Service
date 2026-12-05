import { Binoculars, MoveUpRight } from 'lucide-react'
import { useRemote } from '../app/api'
import { useApp } from '../app/state'
import { arrivalSources, type ArrivalSeries, type TourismArrivals } from '../domain/arrivals'
import { Badge, LocalDate } from '../ui/common'

export function ArrivalsOverview() {
  const { t, locale } = useApp()
  const { data, error, loading, refresh } = useRemote<TourismArrivals>('/tourism/arrivals')
  const daily = data?.daily
  const latest = daily?.rows[0]
  const monthly = data?.monthly
  const number = new Intl.NumberFormat(locale)
  const month = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', timeZone: 'UTC' })
  const max = Math.max(1, ...(monthly?.rows.map(row => row.total) ?? []))
  const statusText = (series: ArrivalSeries | undefined) => error ? t('arrivalReadFailed')
    : !series ? t(loading ? 'loading' : 'unconnected') : t('arrivalStatus_' + series.state)
  const provenance = (series: ArrivalSeries | undefined) => <>
    <span>{statusText(series)}</span>
    {series?.method && <span> · {t(series.method === 'csv' ? 'arrivalCsv' : 'arrivalSnapshot')}</span>}
    {series?.verifiedAt && <span> · {t('arrivalChecked')} <LocalDate value={series.verifiedAt}/></span>}
    {series?.state === 'failed' && series.attemptedAt && <span> · {t('arrivalAttempt')} <LocalDate value={series.attemptedAt}/></span>}
  </>
  const source = (url: string) => <a className="text-link" href={url} target="_blank" rel="noreferrer">
    {t('arrivalAttribution')}<MoveUpRight size={15}/></a>
  return <>
    <article className="data-card arrival-card">
      <span className="shortcut-icon green"><Binoculars size={23}/></span>
      <div>
        <h3>{t('arrivalDaily')}</h3>
        <Badge tone="amber">{t('arrivalProvisional')}</Badge>
        {latest && <><p className="arrival-total"><strong>{number.format(latest.total)}</strong> {t('people')}</p>
          <p className="muted">{t('arrivalAsOf')} <LocalDate value={latest.period}/></p></>}
        <p className="muted" role="status">{provenance(daily)}</p>
        {error && <button className="text-button" type="button" onClick={refresh}>{t('retry')}</button>}
        {source(daily?.source ?? arrivalSources.daily)}
      </div>
    </article>
    <article className="data-card arrival-trend">
      <div>
        <h3>{t('arrivalMonthly')}</h3>
        <Badge tone="green">{t('arrivalFinal')}</Badge>
        <p className="muted">{t('arrivalMonthlyHelp')}</p>
        {!!monthly?.rows.length && <ul className="arrival-bars" aria-label={t('arrivalMonthly')}>
          {monthly.rows.map(row => <li key={row.period}>
            <time dateTime={row.period}>{month.format(new Date(row.period + '-01T00:00:00Z'))}</time>
            <div className="arrival-track" aria-hidden="true"><span style={{ width: row.total / max * 100 + '%' }}/></div>
            <strong>{number.format(row.total)} {t('people')}</strong>
          </li>)}
        </ul>}
        <p className="muted">{provenance(monthly)}</p>
        {source(monthly?.source ?? arrivalSources.monthly)}
      </div>
    </article>
  </>
}

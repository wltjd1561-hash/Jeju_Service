import { useEffect, useRef, useState } from 'react'
import { BusFront, ExternalLink } from 'lucide-react'
import { useApp } from '../app/state'
import type { Place } from '../domain/model'
import { lookupBusRoute, type BusRoute } from '../domain/odsay'
import { placeName } from './common'

export const jejuTimetable = 'https://bus.jeju.go.kr/publicTrafficInformation/generalBusSchedule'

const lookupTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
type Lookup = { state: 'loading' | 'failed' } | { state: 'found'; route: BusRoute; checked: string }

export function useBusKey() {
  const { runtime } = useApp()
  return runtime?.odsay?.origin === location.origin ? runtime.odsay.key : undefined
}

export function BusEstimate({ minutes }: { minutes: number | null }) {
  const { t } = useApp()
  return <span>{minutes === null ? t('unknown') : t('estimated') + ' · ' + minutes + ' ' + t('minute')}</span>
}

export function BusLeg({ from, to, minutes, km }: { from?: Place; to?: Place; minutes: number | null; km?: number | null }) {
  const { locale, t } = useApp()
  const key = useBusKey()
  const [result, setResult] = useState<Lookup>()
  const active = useRef<AbortController>(null)
  useEffect(() => () => active.current?.abort(), [])
  const supported = key && from?.state === 'verified' && to?.state === 'verified' &&
    from.id !== to.id && !from.island && !to.island

  async function lookup() {
    if (!supported || !from || !to || active.current) return
    const request = new AbortController()
    active.current = request
    setResult({ state: 'loading' })
    try {
      const route = await lookupBusRoute(key, from, to, request.signal)
      if (!request.signal.aborted) setResult(route
        ? { state: 'found', route, checked: lookupTime.format(new Date()) }
        : { state: 'failed' })
    } catch {
      if (!request.signal.aborted) setResult({ state: 'failed' })
    } finally {
      active.current = null
    }
  }

  const estimate = <span>{km != null && <>{km.toFixed(1)} km · </>}<BusEstimate minutes={minutes}/></span>
  if (!supported) return estimate
  const label = placeName(from, locale) + ' → ' + placeName(to, locale)
  const found = result?.state === 'found' ? result : undefined
  return <div className="bus-leg">
    <div className="actions">
      {!found && estimate}
      <button type="button" className="text-button bus-query" aria-label={t('busLookup') + ' · ' + label}
        aria-disabled={result?.state === 'loading'} onClick={() => void lookup()}>
        <BusFront size={15} aria-hidden="true"/>{t('busLookup')}
      </button>
    </div>
    <div role="status">
      {result?.state === 'loading' && t('busLoading')}
      {result?.state === 'failed' && <>{t('busUnavailable')} <a className="text-link" href={jejuTimetable} target="_blank" rel="noreferrer">
        <ExternalLink size={15} aria-hidden="true"/>{t('jejuBusTimetable')}</a></>}
      {found && <details className="bus-result">
        <summary>{t('busDuration')} {found.route.total} {t('minute')} · {t('busDetails')}</summary>
        <p>{t('busWalking')} {found.route.walking} {t('minute')} · {t('busTransfers')} {found.route.transfers}</p>
        <ol>{found.route.buses.map((bus, index) => <li key={index}>
          <strong>{t('busNumber')} {bus.numbers.join(', ')}</strong>
          <span>{t('busBoard')} {bus.board} → {t('busAlight')} {bus.alight}</span>
        </li>)}</ol>
        <p className="muted">{t('busChecked')} {found.checked} KST · <a className="text-link" href="https://lab.odsay.com/" target="_blank" rel="noreferrer">powered by www.ODsay.com</a></p>
      </details>}
    </div>
  </div>
}

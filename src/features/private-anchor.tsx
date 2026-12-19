import { useEffect, useRef, useState } from 'react'
import { api } from '../app/api'
import { useApp } from '../app/state'
import { privateAnchorIds, privateReferences, privateScopes, resolvedAnchor } from '../domain/anchors'
import { haversine } from '../domain/planning'
import { searchTerm } from '../domain/catalog'
import type { AnchorReference, AnchorResult, AnchorScope, Place, Preferences } from '../domain/model'
import { Alert, Badge, SearchBox } from '../ui/common'
import { TravelMap } from '../ui/TravelMap'

type Lookup = { rows: AnchorResult[]; query: string; error?: string }
const ramadaNames = new Set(['라마다프라자제주호텔', '라마다프라자호텔', '제주라마다프라자호텔', 'ramadaplazajejuhotel'])
const ramadaAddress = '제주특별자치도 제주시 탑동로 66'
const resolve = (reference: AnchorReference, scope: AnchorScope, signal?: AbortSignal) =>
  reference.method === 'address'
    ? api<AnchorResult | null>('/anchors/resolve', 'POST', { reference, scope }, signal)
    : Promise.resolve(null)

export function usePrivateAnchors(prefs: Preferences) {
  const refs = privateReferences(prefs)
  const key = JSON.stringify(refs)
  const [result, setResult] = useState<{ key: string; places: Place[]; failed: boolean }>()
  useEffect(() => {
    const refs = JSON.parse(key) as ReturnType<typeof privateReferences>
    const scopes = privateScopes.filter(scope => refs[scope])
    if (!scopes.length) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(11000)])
    const requests = scopes.map(scope => resolve(refs[scope]!, scope, signal)
      .then(row => row && resolvedAnchor(privateAnchorIds[scope], row)))
    void Promise.allSettled(requests).then(values => {
      if (controller.signal.aborted) return
      const places = values.flatMap(item => item.status === 'fulfilled' && item.value ? [item.value] : [])
      setResult({ key, places, failed: places.length < requests.length })
    })
    return () => controller.abort()
  }, [key])
  return result?.key === key ? { ...result, loading: false } : {
    places: [], failed: false, loading: Object.values(refs).some(Boolean),
  }
}

export function PrivateAnchorPicker({ scope, value, change, carReturn = true }: {
  scope: AnchorScope; carReturn?: boolean; value?: AnchorReference; change: (value?: AnchorReference) => void
}) {
  const { t, runtime } = useApp()
  const [query, setQuery] = useState('')
  const [lookup, setLookup] = useState<Lookup>()
  const [candidate, setCandidate] = useState<AnchorResult>()
  const [busy, setBusy] = useState(false)
  const [confirmError, setConfirmError] = useState(false)
  const request = useRef<AbortController>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const previewTitle = useRef<HTMLElement>(null)
  const searchLabel = t({ lodging: 'lodgingSearch', arrival: carReturn ? 'returnSearch' : 'destinationAddressSearch',
    departure: 'departureAddress', pickup: 'pickupAddress' }[scope])
  const searchHelp = t({ lodging: 'lodgingSearchHelp', arrival: carReturn ? 'returnSearchHelp' : 'destinationAddressHelp',
    departure: 'exactAddressHelp', pickup: 'exactAddressHelp' }[scope])
  const enabled = runtime?.anchorSearch === 'kakao' || runtime?.anchorSearch === 'demo'
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => { if (candidate) previewTitle.current?.focus() }, [candidate])
  function edit(value: string) {
    request.current?.abort()
    setQuery(value)
    setLookup(undefined)
    setCandidate(undefined)
    setConfirmError(false)
    setBusy(false)
  }
  async function search(value = query) {
    const term = value.trim()
    if (term.length < 2 || !enabled) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setQuery(value); setLookup(undefined); setCandidate(undefined); setConfirmError(false); setBusy(true)
    try {
      const rows = await api<AnchorResult[]>('/anchors/search', 'POST', { query: term, scope },
        AbortSignal.any([controller.signal, AbortSignal.timeout(11000)]))
      if (!controller.signal.aborted) setLookup({ query: term, rows })
    } catch (reason) {
      if (!controller.signal.aborted) setLookup({ query: term, rows: [], error: (reason as { code: string }).code })
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  const canConfirmAddress = candidate?.method === 'address' && lookup?.rows.filter(row => row.method === 'address').length === 1
  const canConfirmLodging = scope === 'lodging' && candidate?.method === 'keyword' && candidate.address.trim().length >= 2
  async function confirm() {
    if (!candidate || !lookup || busy) return
    if (canConfirmAddress) {
      change({ query: lookup.query, method: 'address' })
      edit('')
      return
    }
    if (!canConfirmLodging) return
    const reference = { query: candidate.address.trim(), method: 'address' as const }
    const controller = new AbortController()
    request.current = controller
    setBusy(true); setConfirmError(false)
    try {
      const exact = await resolve(reference, scope, AbortSignal.any([controller.signal, AbortSignal.timeout(11000)]))
      if (controller.signal.aborted) return
      if (exact && haversine(candidate, exact) <= 0.35) {
        change(reference)
        edit('')
      } else setConfirmError(true)
    } catch {
      if (!controller.signal.aborted) setConfirmError(true)
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const showRamadaAddress = !candidate && scope === 'lodging' && runtime?.anchorSearch === 'kakao' && lookup &&
    ramadaNames.has(searchTerm(lookup.query).replace(/\s+/g, '')) &&
    !lookup.rows.some(row => /탑동로\s+66(?![\d-])/.test(row.address))
  return <div className="form-stack private-anchor-picker">
    {scope === 'lodging' && <h3>{t('lodgingOptional')}</h3>}
    {value && <div className="selected-departure actions">
      <strong role="status">{value.query}</strong>
      <button className="text-button" type="button" onClick={() => { change(undefined); edit('') }}>{t('clearAnchor')}</button>
    </div>}
    {value?.method === 'keyword' && <Alert>{t('anchorLegacyName')}</Alert>}
    <div className="anchor-search-row" onKeyDown={event => {
      if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.target instanceof HTMLInputElement) {
        event.preventDefault(); void search()
      }
    }}>
      <SearchBox label={searchLabel} value={query} change={edit} placeholder={searchLabel} inputRef={searchInput}/>
      <button type="button" className="button secondary" disabled={!enabled || busy || query.trim().length < 2} onClick={() => void search()}>{t('search')}</button>
    </div>
    <small className="muted">{searchHelp}</small>
    {!enabled && <small className="muted">{t('anchorSearchUnavailable')}</small>}
    {busy && <p role="status">{t('loading')}</p>}
    <Alert>{lookup?.error ? t(lookup.error) : ''}</Alert>
    {lookup && !lookup.error && !lookup.rows.length && <p role="status">{t('anchorSearchEmpty')}</p>}
    {showRamadaAddress && <p>
      <a className="text-link" href="https://english.visitkorea.or.kr/svc/contents/contentsView.do?vcontsId=98752"
        target="_blank" rel="noreferrer">{t('ramadaOfficialAddress')}</a>{' · '}{ramadaAddress}{' '}
      <button type="button" className="text-button" onClick={() => { void search(ramadaAddress); searchInput.current?.focus() }}>{t('searchThisAddress')}</button>
    </p>}
    {!candidate && !!lookup?.rows.length && <div className="anchor-search-results">
      {lookup.rows.map((row, index) => <button key={index} className="trip-destination" type="button"
        onClick={() => { setConfirmError(false); setCandidate(row) }}>
        <span><strong>{row.name === row.address ? t('addressMatch') : row.name}</strong><small>{row.address}</small></span>
        <Badge>{row.source === 'demo' ? t('demo') : 'Kakao Maps'}</Badge>
      </button>)}
    </div>}
    {candidate && <div className="form-stack anchor-preview">
      <div className="selected-departure form-stack">
        <strong ref={previewTitle} tabIndex={-1}>{candidate.name}</strong>
        {candidate.address !== candidate.name && <small>{candidate.address}</small>}
      </div>
      {(lookup?.rows.length ?? 0) > 1 && <div className="actions">
        <button type="button" className="text-button" disabled={busy} onClick={() => {
          setCandidate(undefined)
          searchInput.current?.focus()
        }}>{t('showAnchorResults')}</button>
      </div>}
      <TravelMap points={[{ id: privateAnchorIds[scope], place: resolvedAnchor(privateAnchorIds[scope], candidate) }]} kakaoOnly={candidate.source === 'kakao'}/>
      {candidate.source === 'kakao' && <a className="text-link" rel="noreferrer" target="_blank"
        href={candidate.placeId ? 'https://place.map.kakao.com/' + candidate.placeId
          : 'https://map.kakao.com/link/map/' + encodeURIComponent(candidate.name) + ',' + candidate.lat + ',' + candidate.lng}>{t('openKakaoMap')}</a>}
      {confirmError && <Alert>{t('lodgingConfirmAddressFailed')}</Alert>}
      {candidate.method === 'keyword' && (!canConfirmLodging || confirmError) && <>
        {!confirmError && <p className="muted">{t('anchorAddressForSave')}</p>}
        <button type="button" className="button secondary" disabled={busy}
          onClick={() => { edit(canConfirmLodging ? candidate.address : ''); searchInput.current?.focus() }}>{t('anchorEnterAddress')}</button>
      </>}
      {candidate.method === 'address' && !canConfirmAddress && <Alert>{t('anchorSearchExact')}</Alert>}
      {(candidate.method === 'address' || canConfirmLodging) && <button type="button" className="button primary"
        disabled={busy || (!canConfirmAddress && !canConfirmLodging)} onClick={() => void confirm()}>
        {t({ lodging: 'confirmLodging', arrival: 'confirmArrival', departure: 'confirmDeparture', pickup: 'confirmPickup' }[scope])}
      </button>}
    </div>}
  </div>
}

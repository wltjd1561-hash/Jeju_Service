import { useEffect, useRef, useState } from 'react'
import { api } from '../app/api'
import { useApp } from '../app/state'
import { privateArrivalId, privateStayId, resolvedAnchor } from '../domain/anchors'
import { searchTerm } from '../domain/catalog'
import type { AnchorReference, AnchorResult, Place, Preferences } from '../domain/model'
import { Alert, Badge, SearchBox } from '../ui/common'
import { TravelMap } from '../ui/TravelMap'

type Scope = 'lodging' | 'arrival'
type Lookup = { rows: AnchorResult[]; query: string; error?: string }
const keys = { lodging: privateStayId, arrival: privateArrivalId }
const ramadaNames = new Set(['라마다프라자제주호텔', '라마다프라자호텔', '제주라마다프라자호텔', 'ramadaplazajejuhotel'])
const ramadaAddress = '제주특별자치도 제주시 탑동로 66'
const resolve = (reference: AnchorReference, scope: Scope, signal?: AbortSignal) =>
  reference.method === 'address'
    ? api<AnchorResult | null>('/anchors/resolve', 'POST', { reference, scope }, signal)
    : Promise.resolve(null)

export function usePrivateAnchors(prefs: Preferences) {
  const key = JSON.stringify([prefs.lodging ?? null, prefs.returnPoint ?? null])
  const [result, setResult] = useState<{ key: string; places: Place[]; failed: boolean }>()
  useEffect(() => {
    const [lodging, arrival] = JSON.parse(key) as [AnchorReference | null, AnchorReference | null]
    if (!lodging && !arrival) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(11000)])
    const requests = [
      ...(lodging ? [resolve(lodging, 'lodging', signal).then(row => row && resolvedAnchor(privateStayId, row))] : []),
      ...(arrival ? [resolve(arrival, 'arrival', signal).then(row => row && resolvedAnchor(privateArrivalId, row))] : []),
    ]
    void Promise.allSettled(requests).then(values => {
      if (controller.signal.aborted) return
      const places = values.flatMap(item => item.status === 'fulfilled' && item.value ? [item.value] : [])
      setResult({ key, places, failed: places.length < requests.length })
    })
    return () => controller.abort()
  }, [key])
  return result?.key === key ? { ...result, loading: false } : {
    places: [], failed: false, loading: Boolean(prefs.lodging || prefs.returnPoint),
  }
}

export function PrivateAnchorPicker({ scope, value, change, carReturn = true }: {
  scope: Scope; carReturn?: boolean; value?: AnchorReference; change: (value?: AnchorReference) => void
}) {
  const { t, runtime } = useApp()
  const [query, setQuery] = useState('')
  const [lookup, setLookup] = useState<Lookup>()
  const [candidate, setCandidate] = useState<AnchorResult>()
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const searchLabel = t(scope === 'lodging' ? 'lodgingSearch' : carReturn ? 'returnSearch' : 'destinationAddressSearch')
  const enabled = runtime?.anchorSearch === 'kakao' || runtime?.anchorSearch === 'demo'
  useEffect(() => () => request.current?.abort(), [])
  function edit(value: string) {
    request.current?.abort()
    setQuery(value)
    setLookup(undefined)
    setCandidate(undefined)
    setPreview(false)
    setBusy(false)
  }
  async function search(value = query) {
    const term = value.trim()
    if (term.length < 2 || !enabled) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setQuery(value); setLookup(undefined); setCandidate(undefined); setPreview(false); setBusy(true)
    try {
      const rows = await api<AnchorResult[]>('/anchors/search', 'POST', { query: term, scope },
        AbortSignal.any([controller.signal, AbortSignal.timeout(11000)]))
      if (!controller.signal.aborted) setLookup({ query: term, rows })
    } catch (reason) {
      if (!controller.signal.aborted) setLookup({ query: term, rows: [], error: (reason as { code: string }).code })
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  const canConfirm = candidate?.method === 'address' && lookup?.rows.filter(row => row.method === 'address').length === 1
  const showRamadaAddress = scope === 'lodging' && runtime?.anchorSearch === 'kakao' && lookup &&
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
    <small className="muted">{t(scope === 'lodging' ? 'lodgingSearchHelp' : carReturn ? 'returnSearchHelp' : 'destinationAddressHelp')}</small>
    {!enabled && <small className="muted">{t('anchorSearchUnavailable')}</small>}
    {busy && <p role="status">{t('loading')}</p>}
    <Alert>{lookup?.error ? t(lookup.error) : ''}</Alert>
    {lookup && !lookup.error && !lookup.rows.length && <p role="status">{t('anchorSearchEmpty')}</p>}
    {showRamadaAddress && <p>
      <a className="text-link" href="https://english.visitkorea.or.kr/svc/contents/contentsView.do?vcontsId=98752"
        target="_blank" rel="noreferrer">{t('ramadaOfficialAddress')}</a>{' · '}{ramadaAddress}{' '}
      <button type="button" className="text-button" onClick={() => { void search(ramadaAddress); searchInput.current?.focus() }}>{t('searchThisAddress')}</button>
    </p>}
    {!!lookup?.rows.length && <div className="anchor-search-results">
      {lookup.rows.map((row, index) => <button key={index} className="trip-destination" type="button"
        aria-pressed={candidate === row} onClick={() => { setCandidate(row); setPreview(true) }}>
        <span><strong>{row.name === row.address ? t('addressMatch') : row.name}</strong><small>{row.address}</small></span>
        <Badge>{row.source === 'demo' ? t('demo') : 'Kakao Maps'}</Badge>
      </button>)}
    </div>}
    {preview && candidate && <div className="form-stack anchor-preview">
      <TravelMap points={[{ id: keys[scope], place: resolvedAnchor(keys[scope], candidate) }]} kakaoOnly={candidate.source === 'kakao'}/>
      {candidate.source === 'kakao' && <a className="text-link" rel="noreferrer" target="_blank"
        href={candidate.placeId ? 'https://place.map.kakao.com/' + candidate.placeId
          : 'https://map.kakao.com/link/map/' + encodeURIComponent(candidate.name) + ',' + candidate.lat + ',' + candidate.lng}>{t('openKakaoMap')}</a>}
      {candidate.method === 'keyword' ? <>
        <p className="muted">{t('anchorAddressForSave')}</p>
        <button type="button" className="button secondary" onClick={() => { edit(''); searchInput.current?.focus() }}>{t('anchorEnterAddress')}</button>
      </> : <>
        {!canConfirm && <Alert>{t('anchorSearchExact')}</Alert>}
        <button type="button" className="button primary" disabled={!canConfirm} onClick={() => {
          if (!lookup) return
          change({ query: lookup.query, method: 'address' })
          edit('')
        }}>{t(scope === 'lodging' ? 'confirmLodging' : 'confirmArrival')}</button>
      </>}
    </div>}
  </div>
}

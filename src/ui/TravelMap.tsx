import { useEffect, useRef, useState } from 'react'
import { useApp } from '../app/state'
import type { Place, RoadLeg } from '../domain/model'
import { Badge, placeName } from './common'
import { RouteDiagram } from './RouteDiagram'

type Point = { id: string; place: Place; number?: number }
type LatLng = { getLat(): number; getLng(): number }
type MapView = { setBounds(bounds: Bounds): void; getBounds(): Bounds; panTo(point: LatLng): void }
type Bounds = { extend(point: LatLng): void; getSouthWest(): LatLng; getNorthEast(): LatLng }
type Overlay = { setMap(map: MapView | null): void }
type Kakao = {
  load(fn: () => void): void
  LatLng: new (lat: number, lng: number) => LatLng
  Map: new (node: HTMLElement, opts: { center: LatLng; level: number }) => MapView
  LatLngBounds: new () => Bounds
  CustomOverlay: new (opts: { content: HTMLElement; position: LatLng; yAnchor: number }) => Overlay
  Polyline: new (opts: { path: LatLng[]; strokeColor: string; strokeWeight: number; strokeOpacity: number }) => Overlay
}

declare global { interface Window { kakao?: { maps: Kakao } } }

let sdk: Promise<Kakao> | undefined
function loadSdk(key: string) {
  sdk ??= new Promise<Kakao>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://dapi.kakao.com/v2/maps/sdk.js?appkey=' + encodeURIComponent(key) + '&autoload=false'
    script.async = true
    const timeout = window.setTimeout(() => reject(Error('mapTimeout')), 8000)
    script.onerror = () => { window.clearTimeout(timeout); reject(Error('mapUnavailable')) }
    script.onload = () => {
      const maps = window.kakao?.maps
      if (!maps) { window.clearTimeout(timeout); reject(Error('mapUnavailable')); return }
      maps.load(() => { window.clearTimeout(timeout); resolve(maps) })
    }
    document.head.append(script)
  })
  return sdk
}
type Props = {
  points: Point[]; selected?: string; pick?: (id: string) => void; connect?: boolean
  onArea?: (bounds: [number, number, number, number] | null) => void
  roads?: RoadLeg[]
}
export function TravelMap(props: Props) {
  const { runtime } = useApp()
  const key = runtime?.mapKey
  if (!key || !props.points.length || props.points.some(point => point.place.state !== 'verified')) return <RouteDiagram {...props}/>
  return <KakaoMap key={key} {...props} sdkKey={key}/>
}
function KakaoMap({ sdkKey, points, selected, pick, onArea, connect, roads }: Props & { sdkKey: string }) {
  const { t, locale } = useApp()
  const node = useRef<HTMLDivElement>(null)
  const map = useRef<MapView | null>(null)
  const key = points.map(point => [point.id, point.place.lat, point.place.lng, placeName(point.place, locale), point.number].join(':')).join('|')
  const segments = JSON.stringify(roads?.filter(road => road.state === 'live' || road.state === 'cached').map(road => road.points) ?? [])
  const next = useRef({ points, pick })
  next.current = { points, pick }
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const [layout, setLayout] = useState<Kakao>()
  useEffect(() => {
    let active = true
    loadSdk(sdkKey).then(maps => {
      if (!active || !node.current) return
      const first = next.current.points[0].place
      map.current = new maps.Map(node.current, { center: new maps.LatLng(first.lat, first.lng), level: 7 })
      setLayout(maps)
      setReady(true)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false; map.current = null }
  }, [sdkKey])
  useEffect(() => {
    if (!layout || !map.current) return
    const view = map.current
    const bounds = new layout.LatLngBounds()
    const markers = next.current.points.map(point => {
      const position = new layout.LatLng(point.place.lat, point.place.lng)
      bounds.extend(position)
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'stop-number'
      button.textContent = point.number?.toString() ?? '•'
      button.setAttribute('aria-label', placeName(point.place, locale))
      button.onclick = () => next.current.pick?.(point.id)
      const marker = new layout.CustomOverlay({ content: button, position, yAnchor: 1 })
      marker.setMap(view)
      return marker
    })
    if (markers.length > 1) view.setBounds(bounds)
    else if (markers.length === 1) view.panTo(bounds.getSouthWest())
    return () => markers.forEach(marker => marker.setMap(null))
  }, [layout, key, locale])
  useEffect(() => {
    if (!layout || !map.current || !selected) return
    const point = next.current.points.find(point => point.id === selected)
    if (point) map.current.panTo(new layout.LatLng(point.place.lat, point.place.lng))
  }, [layout, selected])
  useEffect(() => {
    if (!layout || !map.current) return
    const view = map.current
    const paths = JSON.parse(segments) as ([number, number][] | null)[]
    const polylines = paths.filter(path => path && path.length > 1).map(path => {
      const line = new layout.Polyline({ path: path!.map(([lng, lat]) => new layout.LatLng(lat, lng)),
        strokeColor: '#19705e', strokeWeight: 4, strokeOpacity: .85 })
      line.setMap(view)
      return line
    })
    return () => polylines.forEach(line => line.setMap(null))
  }, [layout, segments])
  if (failed) return <><p className="muted">{t('mapSdkUnavailable')}</p><RouteDiagram points={points} selected={selected} pick={pick} connect={connect} onArea={onArea}/></>
  return <section className="card map-card" aria-label={t('map')}>
    <div className="map-head"><div><h3>{t('map')}</h3><Badge>Kakao Maps</Badge></div>
      {ready && onArea && <button className="button small secondary" onClick={() => {
        const bounds = map.current?.getBounds()
        if (!bounds) return
        const sw = bounds.getSouthWest(), ne = bounds.getNorthEast()
        onArea([sw.getLng(), sw.getLat(), ne.getLng(), ne.getLat()])
      }}>{t('areaSearch')}</button>}</div>
    <div className="map-plane kakao-map" ref={node}/>
    <div className="map-note"><span>{t(ready ? roads?.some(road => road.state === 'live') ? 'roadLive' : 'mapTilesOnly' : 'loading')}</span>
      <a href="https://map.kakao.com/" target="_blank" rel="noreferrer">Kakao Maps</a>
    </div>
  </section>
}

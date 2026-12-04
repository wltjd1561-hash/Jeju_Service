import { useEffect, useRef, useState } from 'react'
import { LocateFixed, Minus, Plus } from 'lucide-react'
import { useApp } from '../app/state'
import type { Place } from '../domain/model'
import { Badge, IconButton, placeName } from './common'

type Point = { id: string; place: Place; number?: number }
export type MapBounds = [number, number, number, number]
const initial: MapBounds = [126.11, 33.17, 127.04, 33.61]
// Schematic coast. No tile service, navigational roads or administrative boundaries.
const coast = [[126.16,33.29],[126.21,33.41],[126.30,33.46],[126.42,33.49],[126.51,33.52],[126.63,33.54],[126.74,33.55],
  [126.86,33.52],[126.94,33.46],[126.93,33.40],[126.86,33.34],[126.81,33.30],[126.72,33.27],[126.57,33.24],[126.43,33.23],
  [126.32,33.22],[126.27,33.20],[126.19,33.23],[126.16,33.29]]
export function RouteDiagram({ points, selected, pick, connect = false, onArea, initialBounds, onViewport }: {
  points: Point[]; selected?: string; pick?: (id: string) => void; connect?: boolean; onArea?: (bounds: MapBounds | null) => void
  initialBounds?: MapBounds; onViewport?: (bounds: MapBounds) => void
}) {
  const { t, locale } = useApp()
  const [bounds, setBounds] = useState(initialBounds ?? initial)
  const [adjusted, setAdjusted] = useState(Boolean(initialBounds))
  const [size, setSize] = useState({ width: 400, height: 300 })
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number; bounds: MapBounds } | null>(null)
  const [left, bottom, right, top] = bounds
  const position = (lng: number, lat: number) => [(lng - left) / (right - left), (top - lat) / (top - bottom)]
  const boundsKey = bounds.join(',')
  useEffect(() => {
    const node = canvas.current
    if (!node) return
    const paint = () => {
      const ctx = node.getContext('2d')
      if (!ctx) return
      const w = node.clientWidth
      const h = node.clientHeight
      if (w && h) setSize(current => current.width === w && current.height === h ? current : { width: w, height: h })
      const scale = Math.min(devicePixelRatio, 2)
      node.width = w * scale
      node.height = h * scale
      ctx.scale(scale, scale)
      ctx.fillStyle = '#eaf3f3'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#dbe8e9'
      ctx.lineWidth = 1
      for (let x = 20; x <= w; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke() }
      for (let y = 20; y <= h; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke() }
      const path = (coordinates: number[][]) => {
        ctx.beginPath()
        coordinates.forEach(([lng, lat], index) => {
          const x = (lng - left) / (right - left) * w
          const y = (top - lat) / (top - bottom) * h
          if (index === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        })
      }
      path(coast)
      ctx.closePath()
      ctx.fillStyle = '#e5eddf'
      ctx.strokeStyle = '#a4bbac'
      ctx.lineWidth = 1.5
      ctx.fill()
      ctx.stroke()
      if (connect && points.length > 1) {
        path(points.map(point => [point.place.lng, point.place.lat]))
        ctx.strokeStyle = '#226b59'
        ctx.lineWidth = 3
        ctx.setLineDash([7, 5])
        ctx.stroke()
        ctx.setLineDash([])
      }
    }
    paint()
    const observer = new ResizeObserver(paint)
    observer.observe(node)
    return () => observer.disconnect()
  }, [boundsKey, left, right, top, bottom, connect, points])
  function zoom(factor: number) {
    setAdjusted(true)
    const x = (left + right) / 2
    const y = (top + bottom) / 2
    const w = Math.min(2, Math.max(.12, (right - left) * factor))
    const h = w * .48
    const next: MapBounds = [x - w / 2, y - h / 2, x + w / 2, y + h / 2]
    setBounds(next)
    onViewport?.(next)
  }
  const pins: { x: number; y: number; points: Point[] }[] = []
  for (const point of points) {
    const [x, y] = position(point.place.lng, point.place.lat)
    if (x * size.width < 18 || (1 - x) * size.width < 18 || y * size.height < 18 || (1 - y) * size.height < 18) continue
    const close = pins.find(pin => Math.hypot((pin.x - x) * size.width, (pin.y - y) * size.height) < 41)
    if (close) close.points.push(point)
    else pins.push({ x, y, points: [point] })
  }
  return <section className="map-card card" aria-label={t('diagram')}>
    <div className="map-head"><div><h3>{t('diagram')}</h3><Badge tone="amber">{t('estimated')}</Badge></div>
      <div className="map-controls">
        <IconButton label={t('zoomIn')} onClick={() => zoom(.7)}><Plus size={18}/></IconButton>
        <IconButton label={t('zoomOut')} onClick={() => zoom(1.4)}><Minus size={18}/></IconButton>
        <IconButton label={t('allPlaces')} onClick={() => { setBounds(initial); setAdjusted(false); onArea?.(null) }}><LocateFixed size={17}/></IconButton>
      </div>
    </div>
    <div className="map-plane">
      <canvas ref={canvas} aria-hidden="true" onPointerDown={event => {
        drag.current = { x: event.clientX, y: event.clientY, bounds }
        event.currentTarget.setPointerCapture(event.pointerId)
      }} onPointerMove={event => {
        if (!drag.current) return
        const [l, b, r, top] = drag.current.bounds
        const dx = (event.clientX - drag.current.x) / event.currentTarget.clientWidth * (r - l)
        const dy = (event.clientY - drag.current.y) / event.currentTarget.clientHeight * (top - b)
        if (Math.abs(dx) + Math.abs(dy) > .002) setAdjusted(true)
        setBounds([l - dx, b + dy, r - dx, top + dy])
      }} onPointerUp={() => { if (drag.current && adjusted) onViewport?.(bounds); drag.current = null }} onPointerCancel={() => { drag.current = null }}/>
      {pins.map(pin => {
        const first = pin.points[0]
        const active = pin.points.findIndex(point => point.id === selected)
        const next = pin.points[(active + 1) % pin.points.length]
        const label = pin.points.map(point => (point.number ? point.number + '. ' : '') + placeName(point.place, locale)).join(', ')
        return <button type="button" key={first.id} className={'map-pin' + (active >= 0 ? ' selected' : '')}
          title={label} style={{ left: pin.x * 100 + '%', top: pin.y * 100 + '%' }} aria-label={label}
          aria-pressed={active >= 0} onClick={() => pick?.(next.id)}>
          {pin.points.length > 1 ? pin.points.length + '+' : first.number ?? '•'}
        </button>
      })}
      <span className="map-north" aria-hidden="true">N ↑</span>
      {points.length === 0 && <span className="map-empty">{t('mapUnavailable')}</span>}
    </div>
    <div className="map-note"><span>{t(points.some(point => point.place.state === 'verified') ? 'sourcedDiagramNote' : 'diagramNote')}</span>
      {onArea && adjusted && <button className="button small primary" onClick={() => onArea(bounds)}>{t('areaSearch')}</button>}
    </div>
  </section>
}

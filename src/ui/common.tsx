import { privatePickupId, privateStayId } from '../domain/anchors'
import { useEffect, useRef, useState, type FormEventHandler, type ReactNode, type Ref } from 'react'
import { AlertCircle, ArrowRight, Bookmark, ChevronLeft, ChevronRight, Compass, LoaderCircle, MapPin, Mountain, Search, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useApp } from '../app/state'
import type { Place, Warning } from '../domain/model'
import type { Remote, Results } from '../app/api'

export const asset = (path: string) => import.meta.env.BASE_URL + path.replace(/^\//, '')
export const photo = (key: string) => asset('photos/' + key + '.webp')
export function Brand() {
  return <Link to="/" className="brand" aria-label="JEJU:ON"><span className="brand-icon"><Mountain size={22}/><i /></span><span>JEJU<span className="brand-colon">:</span>ON</span></Link>
}
export const Arrow = () => <ArrowRight size={17} aria-hidden="true" />
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'green' | 'amber' }) {
  return <span className={'badge ' + tone}>{children}</span>
}
export function PageHead({ eyebrow, title, children, actions }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return <header className="page-head"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1>{children && <p className="subtitle">{children}</p>}</div>{actions && <div className="actions">{actions}</div>}</header>
}
export function SectionHead({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="section-head"><div><h2>{title}</h2>{children && <p>{children}</p>}</div>{action}</div>
}
export function Alert({ children, retry }: { children: ReactNode; retry?: () => void }) {
  const { t } = useApp()
  if (!children) return null
  return <div className="alert" role="alert"><AlertCircle size={18}/><span>{children}</span>
    {retry && <button type="button" className="button small secondary" onClick={retry}>{t('retry')}</button>}
  </div>
}
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="empty"><Compass size={26}/><p>{children}</p>{action}</div>
}
export function Load({ small = false }: { small?: boolean }) {
  const { t } = useApp()
  return small ? <LoaderCircle size={16} className="spin" aria-label={t('loading')} /> : <div className="skeleton" role="status" aria-label={t('loading')}><i /><i /><i /></div>
}
export function RemoteBlock<T>({ remote, children }: { remote: Remote<T>; children: (data: T) => ReactNode }) {
  const { t } = useApp()
  if (remote.loading && remote.data === undefined) return <Load/>
  if (remote.error) return <Alert retry={['offline', 'rateLimit', 'serverError'].includes(remote.error) ? remote.refresh : undefined}>{t(remote.error)}</Alert>
  if (remote.data === undefined) return null
  return children(remote.data)
}
export function Field({ label, children, className = '' }: { label: ReactNode; children: ReactNode; className?: string }) {
  return <label className={'field ' + className}><span>{label}</span>{children}</label>
}
export function Select({ label, value, options, onChange, empty, className }: {
  label: string; value: string; options: readonly (string | [string, string])[]; onChange: (value: string) => void; empty?: string; className?: string
}) {
  const { t } = useApp()
  return <Field label={label} className={className}><select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
    {empty !== undefined && <option value="">{empty}</option>}
    {options.map(option => {
      const [value, label] = typeof option === 'string' ? [option, t(option)] : option
      return <option key={value} value={value}>{label}</option>
    })}
  </select></Field>
}
export function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (enabled: boolean) => void; disabled?: boolean }) {
  return <label className="check"><input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)}/><span>{label}</span></label>
}
export function Pills({ choices, active, toggle, label }: { choices: readonly string[]; active: string[]; toggle: (key: string) => void; label: string }) {
  const { t } = useApp()
  return <div role="group" aria-label={label} className="pills">{choices.map(choice => <button className="pill" type="button" key={choice}
    aria-pressed={active.includes(choice)} onClick={() => toggle(choice)}>{t(choice)}</button>)}</div>
}
export function Pagination<T>({ data, page, setPage }: { data: Results<T>; page: number; setPage: (value: number) => void }) {
  const { t } = useApp()
  const pages = Math.ceil(data.total / data.perPage)
  if (pages <= 1) return null
  return <nav className="pagination" aria-label={t('results')}><button className="button secondary small" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={16}/>{t('previous')}</button>
    <span>{page} / {pages}</span><button className="button secondary small" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('next')}<ChevronRight size={16}/></button></nav>
}
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { t } = useApp()
  useEffect(() => { const node = ref.current; node?.showModal(); return () => node?.close() }, [])
  return <dialog ref={ref} aria-label={title} onCancel={event => { event.preventDefault(); onClose() }}>
    <div className="dialog-head"><h2>{title}</h2><button type="button" className="icon-button" aria-label={t('close')} onClick={onClose}><X size={20}/></button></div>
    {children}
  </dialog>
}
export function Confirm({ label, run, children, disabled }: { label: string; run: () => void; children?: ReactNode; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const { t } = useApp()
  return <><button className="button small secondary danger" disabled={disabled} onClick={() => setOpen(true)}>{label}</button>
    {open && <Modal title={label} onClose={() => setOpen(false)}><p>{children ?? t('confirmDelete')}</p><div className="actions">
      <button className="button secondary" onClick={() => setOpen(false)}>{t('cancel')}</button>
      <button className="button danger-fill" onClick={() => { run(); setOpen(false) }}>{label}</button>
    </div></Modal>}</>
}
export function IconButton({ label, onClick, children, pressed, disabled }: { label: string; onClick: () => void; children: ReactNode; pressed?: boolean; disabled?: boolean }) {
  return <button type="button" title={label} aria-label={label} className="icon-button" aria-pressed={pressed} onClick={onClick} disabled={disabled}>{children}</button>
}
export function SearchBox({ value, change, submit, label, placeholder, onComposition, inputRef, descriptionId }: {
  value: string; change: (value: string) => void; submit?: FormEventHandler; label: string; placeholder?: string; onComposition?: (value: boolean) => void; inputRef?: Ref<HTMLInputElement>; descriptionId?: string
}) {
  const input = <><Search size={21} aria-hidden="true"/><input ref={inputRef} type="search" aria-label={label} aria-describedby={descriptionId} placeholder={placeholder ?? label} maxLength={100} value={value}
    onKeyDown={event => { if (!submit && event.key === 'Enter') event.preventDefault() }}
    onCompositionStart={() => onComposition?.(true)} onCompositionEnd={() => onComposition?.(false)} onChange={event => change(event.target.value)}/></>
  return submit ? <form role="search" className="search-box" onSubmit={submit}>{input}<button className="button primary">{label}<Arrow/></button></form>
    : <div className="search-box">{input}</div>
}
export function Favorite({ id }: { id: string }) {
  const { favoriteIds, favorite, t } = useApp()
  const active = favoriteIds.includes(id)
  return <IconButton label={t(active ? 'removeFavorite' : 'addFavorite')} pressed={active} onClick={() => void favorite(id)}><Bookmark size={19} fill={active ? 'currentColor' : 'none'}/></IconButton>
}
export function Money({ amount }: { amount: number }) {
  const { locale } = useApp()
  return <>{new Intl.NumberFormat(locale, { style: 'currency', currency: 'KRW', maximumFractionDigits: 0 }).format(amount)}</>
}
export function LocalDate({ value }: { value: string }) {
  const { locale } = useApp()
  return <time dateTime={value}>{new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Seoul', dateStyle: 'medium' }).format(new Date(value))}</time>
}
export function placeName(place: Place | undefined, locale: 'ko' | 'en' | 'ja', fallback = '') {
  return place ? place.names[locale] || place.names.ko : fallback
}
export function PlaceImage({ place, className }: { place: Place; className?: string }) {
  const { locale } = useApp()
  return place.photo ? <img className={className} src={photo(place.photo === 'east' ? 'east-800' : place.photo)} alt={placeName(place, locale)} loading="lazy"/>
    : <div className={'image-placeholder ' + (className ?? '')} data-region={place.region} aria-hidden="true"><Mountain size={55} strokeWidth={1.1}/></div>
}
export function PlaceCard({ place, active, select, linkState }: { place: Place; active?: boolean; select?: () => void; linkState?: unknown }) {
  const { t, locale } = useApp()
  return <article className={'card place-card' + (active ? ' highlighted' : '')}>
    <Link to={'/places/' + place.id} state={linkState} className="image-link" aria-label={placeName(place, locale)}><PlaceImage place={place}/></Link>
    <div className="card-body"><div className="card-meta"><span><MapPin size={14}/>{t(place.region)}</span><Badge tone="amber">{t(place.state)}</Badge></div>
      <div className="card-title"><h3><Link to={'/places/' + place.id} state={linkState}>{placeName(place, locale)}</Link></h3><Favorite id={place.id}/></div>
      <p>{t(place.category)} · {t(place.setting)}{!place.names[locale] && ' · ' + t('originalPlaceName')}</p>
      {place.season && place.seasonSource && <Badge tone="green">{t(place.season)} · {t('verified')}</Badge>}
      {select && <button className="text-button" onClick={select}>{t('map')} <Arrow/></button>}
    </div>
  </article>
}
export function Warnings({ warnings }: { warnings: Warning[] }) {
  const { places, locale, t } = useApp()
  const distinct = [...new Map(warnings.map(warning => [warning.key + warning.place, warning])).values()]
  if (!distinct.length) return null
  return <div className="notice"><AlertCircle size={18}/><ul>{distinct.map(({ key, place }) =>
    <li key={key + place}>{t(key)}{place ? ' · ' + placeName(places.find(item => item.id === place), locale, t(place === privatePickupId ? 'rentalPickup' : place === privateStayId ? 'lodgingCheckIn' : 'place')) : ''}</li>)}</ul></div>
}

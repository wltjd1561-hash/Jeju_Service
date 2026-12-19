import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api, useRemote } from '../app/api'
import { useApp } from '../app/state'
import type { Place, Trip } from '../domain/model'
import { TripSummary } from '../ui/itinerary'
import { Alert, Check, Load, Modal, Select } from '../ui/common'
import { addToDraft, draftPath, listDrafts, newManualDraft, saveDraft, savedDraft } from './trip-draft'

type Target = { kind: 'draft' | 'saved'; id: string } | { kind: 'new' }
type AddSelection = { target: Target | null; date: string; allowDuplicate: boolean }
const loginSelectionKey = 'jeju.addPlaceLoginSelection'
function restoreSelection(key: string): AddSelection | null {
  try {
    const entry = JSON.parse(sessionStorage.getItem(loginSelectionKey) ?? 'null') as { key: string; selection: AddSelection } | null
    return entry?.key === key ? entry.selection : null
  } catch { return null }
}

export function AddPlaceToTrip({ place, onClose, preferSaved }: { place: Place; onClose: () => void; preferSaved: boolean }) {
  const { t, locale, user, sessionLoading } = useApp()
  const location = useLocation()
  const navigate = useNavigate()
  const [drafts] = useState(listDrafts)
  const remote = useRemote<Trip[]>(user ? '/trips' : null)
  const saved = user ? remote.data ?? [] : []
  const [restored] = useState(() => restoreSelection(location.key))
  const [target, setTarget] = useState<Target | null>(() => restored?.target ?? (preferSaved ? null : drafts[0] ? { kind: 'draft', id: drafts[0].id } : { kind: 'new' }))
  const [date, setDate] = useState(restored?.date ?? '')
  const [allowDuplicate, setAllowDuplicate] = useState(restored?.allowDuplicate ?? false)
  useEffect(() => {
    try { sessionStorage.removeItem(loginSelectionKey) } catch { /* Storage may be unavailable. */ }
  }, [])
  const [duplicateFound, setDuplicateFound] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const trip = target && target.kind !== 'new' ? (target.kind === 'draft' ? drafts : saved).find(value => value.id === target.id) : undefined
  const day = trip?.days.find(value => value.date === (date || trip.days[0].date))
  const dayNumber = trip && day ? trip.days.indexOf(day) + 1 : 1
  const duplicate = duplicateFound || Boolean(day?.items.some(item => item.place === place.id))
  const draftName = (value: Trip) => t(value.origin === 'ai' ? 'aiDraft' : value.origin === 'manual' ? 'manualDraft' : 'tripDrafts')
  const duration = (value: Trip) => new Intl.NumberFormat(locale, { style: 'unit', unit: 'day' }).format(value.days.length)
  const dayLabel = (index: number) => locale === 'en' ? 'Day ' + index : index + t('day')
  const confirm = target?.kind === 'draft' && trip
    ? t('addToDraftDay').replace('{type}', draftName(trip)).replace('{day}', dayLabel(dayNumber))
    : t(target?.kind === 'saved' ? 'addToSavedTrip' : target?.kind === 'new' ? 'startTripWithPlace' : 'chooseTripDestination')
  function pick(next: Target) {
    setTarget(next)
    setDate('')
    setAllowDuplicate(false)
    setDuplicateFound(false)
    setError('')
  }
  async function add() {
    if (!target || busy || (duplicate && !allowDuplicate)) return
    if (target.kind === 'new') {
      const draft = newManualDraft(t('defaultTitle'), place)
      if (!saveDraft(draft)) { setError('draftStorageFailed'); return }
      navigate(draftPath(draft.id))
      return
    }
    if (!day) return
    setBusy(true)
    setError('')
    try {
      const path = '/trips/' + encodeURIComponent(target.id)
      const latest = target.kind === 'draft' ? savedDraft(target.id) : await api<Trip>(path)
      const index = latest?.days.findIndex(value => value.date === day.date) ?? -1
      if (!latest || index < 0) { setError('tripDayUnavailable'); return }
      if (latest.days[index].items.length >= 30) { setError('addTripDayFull'); return }
      if (latest.prefs.catalog && latest.prefs.catalog !== place.state) { setError('catalogMismatch'); return }
      if (!allowDuplicate && latest.days[index].items.some(item => item.place === place.id)) { setDuplicateFound(true); return }
      const updated = addToDraft(latest, index, place)
      if (updated === latest) { setError('addTripDayNoTime'); return }
      if (target.kind === 'draft') {
        if (!saveDraft(updated)) { setError('draftStorageFailed'); return }
        navigate(draftPath(latest.id) + '&day=' + (index + 1))
      } else {
        await api(path, 'PATCH', updated)
        navigate(path + '?day=' + (index + 1))
      }
    } catch (reason) {
      setError((reason as { code?: string }).code ?? 'serverError')
    } finally { setBusy(false) }
  }
  function option(value: Trip, kind: 'draft' | 'saved') {
    return <label className="trip-destination" key={value.id}>
      <input type="radio" name="trip-destination" checked={target?.kind === kind && target.id === value.id} onChange={() => pick({ kind, id: value.id })}/>
      <span><strong>{value.title || t('defaultTitle')}</strong><small>{kind === 'draft' && draftName(value) + ' · '}{duration(value)}</small><TripSummary trip={value}/></span>
    </label>
  }
  function rememberSelection() {
    try {
      sessionStorage.setItem(loginSelectionKey, JSON.stringify({ key: location.key, selection: { target, date, allowDuplicate } }))
    } catch { /* Draft contents remain in local storage. */ }
  }
  const backParams = new URLSearchParams(location.search)
  backParams.set('add', 'saved')
  return <Modal title={t('addToTrip')} onClose={() => { if (!busy) onClose() }}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); void add() }}>
      <fieldset className="trip-destinations form-stack" disabled={busy}>
        <legend>{t('chooseTripDestination')}</legend>
        <section><h3>{t('browserTripDrafts')}</h3>
          {drafts.length ? drafts.map(draft => option(draft, 'draft')) : <p className="muted">{t('noBrowserTripDrafts')}</p>}
        </section>
        <section><h3>{t('savedTripDestinations')}</h3>
          {sessionLoading || (user && remote.loading) ? <span role="status"><Load small/></span>
            : !user ? <Link className="text-link" to="/login" onClick={rememberSelection} state={{ back: location.pathname + '?' + backParams, backState: location.state }}>{t('loginForSavedTrips')}</Link>
            : remote.error ? <Alert retry={remote.refresh}>{t(remote.error)}</Alert>
            : saved.length ? saved.map(value => option(value, 'saved')) : <p className="muted">{t('noSavedTripDestinations')}</p>}
        </section>
        <label className="trip-destination">
          <input type="radio" name="trip-destination" checked={target?.kind === 'new'} onChange={() => pick({ kind: 'new' })}/>
          <strong>{t('startTripWithPlace')}</strong>
        </label>
        {trip && day && trip.days.length > 1 && <Select label={t('addTripDay')} value={day.date}
          options={trip.days.map((entry, index) => [entry.date, dayLabel(index + 1) + ' · ' + entry.date])}
          onChange={value => { setDate(value); setAllowDuplicate(false); setDuplicateFound(false); setError('') }}/>}
        {duplicate && <div>
          <Alert>{t('duplicateTripPlace')}</Alert>
          <Check label={t('allowDuplicateTripPlace')} checked={allowDuplicate} onChange={setAllowDuplicate}/>
        </div>}
      </fieldset>
      <Alert>{error ? t(error) : ''}</Alert>
      {busy && <p role="status" className="muted">{t('addingTripPlace')}</p>}
      <button className="button primary" disabled={busy || !target || (target.kind !== 'new' && !day) || (duplicate && !allowDuplicate)}>{confirm}</button>
    </form>
  </Modal>
}

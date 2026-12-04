import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { type Locale, type Place, type SessionUser, type RuntimeInfo } from '../domain/model'
import { translation } from './i18n'
import { api, readLocal, useRemote, writeLocal } from './api'

type AppState = {
  locale: Locale; t: (key: string) => string; changeLocale: (locale: Locale) => void;
  user: SessionUser | null; sessionLoading: boolean; setUser: (user: SessionUser | null) => void;
  runtime?: RuntimeInfo; runtimeError: string; reloadRuntime: () => void; places: Place[]; catalogError: string; reloadCatalog: () => void;
  favoriteIds: string[]; favorite: (place: string) => Promise<void>; requireUser: () => boolean;
  notify: (message: string) => void;
}
const Context = createContext<AppState | null>(null)
export function useApp() {
  const context = useContext(Context)
  if (!context) throw new Error('Application context unavailable.')
  return context
}
export function AppProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(() => readLocal('jeju.locale', 'ko'))
  const [user, setProfile] = useState<SessionUser | null>(null)
  const [message, setMessage] = useState('')
  const session = useRemote<SessionUser | null>('/session')
  const runtime = useRemote<RuntimeInfo>('/runtime')
  const catalog = useRemote<Place[]>('/places/catalog')
  const favorites = useRemote<string[]>(user ? '/favorites' : null)
  const location = useLocation()
  const navigate = useNavigate()
  const t = useMemo(() => (key: string) => translation(locale, key), [locale])
  useEffect(() => {
    if (session.data !== undefined) {
      setProfile(session.data)
      if (session.data) setLocale(session.data.locale)
    }
  }, [session.data])
  useEffect(() => {
    document.documentElement.lang = locale
    writeLocal('jeju.locale', locale)
    document.title = 'JEJU:ON — ' + t('heroKicker')
  }, [locale, t])
  useEffect(() => {
    if (!message) return
    const timeout = setTimeout(() => setMessage(''), 4200)
    return () => clearTimeout(timeout)
  }, [message])
  function requireUser() {
    if (user) return true
    navigate('/login', { state: { back: location.pathname + location.search } })
    return false
  }
  function setUser(next: SessionUser | null) {
    favorites.setData(undefined)
    setProfile(next)
    if (next) setLocale(next.locale)
  }
  function changeLocale(next: Locale) {
    setLocale(next)
    if (user) api<SessionUser>('/account', 'PATCH', { nickname: user.nickname, locale: next })
      .then(setProfile).catch(error => setMessage(t(error.code)))
  }
  async function favorite(id: string) {
    if (!requireUser()) return
    const enabled = !favorites.data?.includes(id)
    try {
      await api('/favorites/' + id, 'PUT', { enabled })
      favorites.setData(old => enabled ? [...new Set([...(old ?? []), id])] : (old ?? []).filter(item => item !== id))
      setMessage(t(enabled ? 'saved' : 'success'))
    } catch (error) {
      setMessage(t((error as { code: string }).code))
    }
  }
  return <Context.Provider value={{
    locale, t, changeLocale, user, sessionLoading: session.loading, setUser,
    runtime: runtime.data, runtimeError: runtime.error, reloadRuntime: runtime.refresh, places: catalog.data ?? [], catalogError: catalog.error, reloadCatalog: catalog.refresh,
    favoriteIds: user ? favorites.data ?? [] : [], favorite, requireUser, notify: setMessage,
  }}>
    {children}
    <div className="toast-area" aria-live="polite">{message && <div className="toast">{message}</div>}</div>
  </Context.Provider>
}

import { useState } from 'react'
import { ArrowRight, LockKeyhole, LogOut, UserRound } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../app/api'
import { useApp } from '../app/state'
import { locales, type Locale, type SessionUser } from '../domain/model'
import { Alert, Badge, Confirm, Empty, Field, Load, PageHead, Select, photo } from '../ui/common'

const profiles = [
  ['traveler', 'traveler@example.test'], ['companion', 'companion@example.test'], ['admin', 'admin@example.test'],
]
export function SignIn({ signup = false }: { signup?: boolean }) {
  const { t, locale, setUser, runtime } = useApp()
  const nav = useNavigate()
  const location = useLocation()
  const back = (location.state as { back?: string } | null)?.back
  const destination = back && /^\/(?!\/)[^\\]*$/.test(back) ? back : '/trips'
  const [email, setEmail] = useState('')
  const [secret, setSecret] = useState('')
  const [nickname, setNickname] = useState('')
  const [invite, setInvite] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function login(demoEmail?: string) {
    setBusy(true); setError('')
    try {
      const session = await api<SessionUser>(signup ? '/auth/signup' : '/auth/login', 'POST', {
        email: demoEmail ?? email.trim(), password: demoEmail ? 'JejuOn-demo-2026!' : secret, ...(signup ? { nickname, locale, invitation: invite } : {}),
      })
      setUser(session)
      nav(demoEmail === 'admin@example.test' && !back ? '/admin' : destination, { replace: true })
    } catch (error) { setError((error as { code: string }).code) }
    finally { setBusy(false) }
  }
  return <div className="shell page">
    <div className="login-layout card">
      <div className="login-visual"><img src={photo('forest')} alt=""/><div><span className="hero-kicker">JEJU:ON</span><h2>{t('heroTitle')}<br/>{t('heroAccent')}</h2></div></div>
      <div className="login-main">
        <Badge tone="green">{t(runtime?.production ? 'productionMode' : 'demoMode')}</Badge><h1>{t(signup ? 'signup' : 'login')}</h1>
        <p className="muted">{t(runtime?.production ? 'productionAccountHelp' : 'demoAccountHelp')}</p>
        <Alert>{error ? t(error) : ''}</Alert>
        {signup && runtime?.production && !runtime.inviteSignup ? <Empty>{t('inviteRequired')}</Empty> : <form className="form-stack" onSubmit={event => { event.preventDefault(); void login() }}>
          {signup && <Field label={t('nickname')}><input required minLength={2} maxLength={26} value={nickname} onChange={e => setNickname(e.target.value)} autoComplete="nickname"/></Field>}
          <Field label={t('email')}><input required type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" maxLength={150}/></Field>
          <Field label={t('password')}><input required type="password" value={secret} onChange={e => setSecret(e.target.value)} minLength={signup && runtime?.production ? 12 : 8}
            maxLength={128} autoComplete={signup ? 'new-password' : 'current-password'}/></Field>
          {signup && runtime?.production && <Field label={t('inviteCode')}><input type="password" required maxLength={200} value={invite}
            onChange={e => setInvite(e.target.value)} autoComplete="off"/></Field>}
          <button className="button primary" disabled={busy || !runtime}>{busy ? <Load small/> : <LockKeyhole size={17}/>}
            {t(signup ? 'signup' : 'login')}</button>
          {(signup || runtime?.inviteSignup) && <Link className="text-link" to={signup ? '/login' : '/signup'} state={location.state}>{t(signup ? 'login' : 'signup')} <ArrowRight size={16}/></Link>}
        </form>}
        {!signup && runtime && !runtime.production && <div className="demo-accounts"><h2>{t('demoAccounts')}</h2><div className="actions">{profiles.map(([label, email]) =>
          <button key={email} className="button secondary small" type="button" disabled={busy} onClick={() => void login(email)}>
            <UserRound size={16}/>{t(label)}</button>)}</div></div>}
      </div>
    </div>
  </div>
}
export function Account() {
  const { user, setUser, t, locale, notify, sessionLoading, runtime } = useApp()
  const nav = useNavigate()
  const [nickname, setNickname] = useState<string | undefined>()
  const [localeValue, setLocaleValue] = useState<Locale | undefined>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function action(path: string, method: string, body?: unknown) {
    setBusy(true); setError('')
    try {
      const result = await api<SessionUser | null>(path, method, body)
      setUser(result)
      if (!result) nav('/')
      else { notify(t('success')); setNickname(undefined); setLocaleValue(undefined) }
    } catch (error) { setError((error as { code: string }).code) }
    finally { setBusy(false) }
  }
  return <div className="shell page"><PageHead title={t('account')}/>
    {sessionLoading && <Load/>}
    {!user && !sessionLoading && <Empty action={<Link className="button primary" to="/login">{t('login')}</Link>}>{t('loginToContinue')}</Empty>}
    {user && <section className="card panel narrow form-stack">
      <Alert>{error ? t(error) : ''}</Alert>
      <form className="form-stack" onSubmit={event => { event.preventDefault(); void action('/account', 'PATCH', { nickname: nickname ?? user.nickname, locale: localeValue ?? locale }) }}>
        <Field label={t('nickname')}><input required minLength={2} maxLength={26} value={nickname ?? user.nickname} onChange={e => setNickname(e.target.value)}/></Field>
        <Select label={t('language')} value={localeValue ?? locale} options={locales.map((key, i) => [key, ['한국어', 'English', '日本語'][i]])}
          onChange={value => setLocaleValue(value as Locale)}/>
        <button className="button primary" disabled={busy}>{t('save')}</button>
      </form>
      <div className="actions">
        <button className="button secondary" disabled={busy} onClick={() => void action('/auth/logout', 'POST')}><LogOut size={17}/>{t('logout')}</button>
        {!user.fixture && <Confirm label={t('deleteAccount')} run={() => void action('/account', 'DELETE')}>{t(runtime?.production ? 'productionPrivacy' : 'privacyCopy')}</Confirm>}
        {user.role === 'admin' && <Link className="button secondary" to="/admin">{t('admin')}</Link>}
      </div>
      <Link className="text-link" to="/privacy">{t('privacy')}</Link>
    </section>}
  </div>
}

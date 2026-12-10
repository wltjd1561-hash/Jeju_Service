import { lazy, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { createHashRouter, createRoutesFromElements, Link, NavLink, Outlet, Route, RouterProvider, useLocation } from 'react-router-dom'
import { Compass, Globe2, House, MapPinned, MessageCircle, Search, UserRound } from 'lucide-react'
import { AppProvider, useApp } from './state'
import { Brand, Empty, Load } from '../ui/common'
import Home from '../features/home'
import type { Locale } from '../domain/model'
import './styles.css'

const Planner = lazy(() => import('../features/planner'))
const Explore = lazy(() => import('../features/explore'))
const Place = lazy(() => import('../features/explore').then(m => ({ default: m.PlaceDetail })))
const Trips = lazy(() => import('../features/trips').then(m => ({ default: m.Trips })))
const Trip = lazy(() => import('../features/trips').then(m => ({ default: m.TripRoute })))
const Shared = lazy(() => import('../features/trips').then(m => ({ default: m.SharedTrip })))
const Community = lazy(() => import('../features/community'))
const Post = lazy(() => import('../features/community').then(m => ({ default: m.CommunityDetail })))
const Publish = lazy(() => import('../features/community').then(m => ({ default: m.Publish })))
const SignIn = lazy(() => import('../features/account').then(m => ({ default: m.SignIn })))
const Account = lazy(() => import('../features/account').then(m => ({ default: m.Account })))
const Info = lazy(() => import('../features/info'))
const Admin = lazy(() => import('../features/admin'))

const links = [
  { label: 'home', path: '/', icon: House },
  { label: 'plan', path: '/plan', icon: Compass },
  { label: 'explore', path: '/explore', icon: MapPinned },
  { label: 'community', path: '/community', icon: MessageCircle },
  { label: 'trips', path: '/trips', icon: UserRound },
]

function Layout() {
  const { t, user, locale, changeLocale } = useApp()
  const location = useLocation()
  const pathname = location.pathname
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  const nav = (mobile = false) => <nav className={mobile ? 'mobile-nav' : 'main-nav'} aria-label={t('menu')}>
    {links.map(({ path, label, icon: Icon }) => <NavLink to={path} key={path} end={path === '/'} className={({ isActive }) =>
      (isActive || (path === '/explore' && pathname.startsWith('/places/')) ? 'active' : '')}>
      {mobile && <Icon size={20}/>}<span>{t(label)}</span>
    </NavLink>)}
  </nav>
  return <>
    <a className="skip-link" href="#main" onClick={event => {
      event.preventDefault(); document.getElementById('main')?.focus()
    }}>{t('skip')}</a>
    <header className="site-header">
      <div className="shell header-inner">
        <Brand/>
        {nav()}
        <div className="header-actions">
          <Link className="header-search icon-button" aria-label={t('search')} to="/explore"><Search size={19}/></Link>
          <label className="language"><Globe2 size={17}/><select aria-label={t('language')} value={locale} onChange={event => changeLocale(event.target.value as Locale)}>
            <option value="ko">한국어</option><option value="en">EN</option><option value="ja">日本語</option>
          </select></label>
          <Link className="button account-link" to={user ? '/account' : '/login'}><UserRound size={16}/><span>{user ? user.nickname : t('login')}</span></Link>
          {user?.role === 'admin' && <Link className="text-link desktop-admin" to="/admin">{t('admin')}</Link>}
        </div>
      </div>
    </header>
    <main id="main" tabIndex={-1}>
      <Suspense fallback={<div className="shell page"><Load/></div>}>
        <Outlet/>
      </Suspense>
    </main>
    <footer className="site-footer">
      <div className="shell footer-inner"><div><Brand/><p>{t('prototype')}</p></div>
        <nav aria-label={t('about')}>{['about', 'sources', 'terms', 'privacy'].map(key => <Link key={key} to={'/' + key}>{t(key)}</Link>)}</nav>
      </div>
    </footer>
    {nav(true)}
  </>
}

function NotFound() {
  const { t } = useApp()
  return <div className="shell page"><Empty action={<Link className="button primary" to="/">{t('home')}</Link>}>{t('notFound')}</Empty></div>
}

const router = createHashRouter(createRoutesFromElements(
  <Route element={<AppProvider><Layout/></AppProvider>}>
    <Route path="/" element={<Home/>}/>
    <Route path="/plan" element={<Planner/>}/>
    <Route path="/explore" element={<Explore/>}/>
    <Route path="/places/:id" element={<Place/>}/>
    <Route path="/trips" element={<Trips/>}/>
    <Route path="/trips/new" element={<Trip/>}/>
    <Route path="/trips/:id" element={<Trip/>}/>
    <Route path="/share/:token" element={<Shared/>}/>
    <Route path="/community" element={<Community/>}/>
    <Route path="/community/new" element={<Publish/>}/>
    <Route path="/community/:id" element={<Post/>}/>
    <Route path="/login" element={<SignIn key="login"/>}/>
    <Route path="/signup" element={<SignIn key="signup" signup/>}/>
    <Route path="/account" element={<Account/>}/>
    <Route path="/admin" element={<Admin/>}/>
    {(['about', 'sources', 'privacy', 'terms'] as const).map(page => <Route key={page} path={'/' + page} element={<Info page={page}/>}/>)}
    <Route path="*" element={<NotFound/>}/>
  </Route>,
))

createRoot(document.getElementById('root')!).render(<RouterProvider router={router}/>)

import { useState } from 'react'
import { Binoculars, CalendarDays, CloudSun, Compass, MapPin, MoveUpRight, Route, Sparkles, UsersRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../app/state'
import { useRemote, type Results } from '../app/api'
import type { Post } from '../domain/model'
import { regions } from '../domain/catalog'
import { Arrow, Badge, photo, RemoteBlock, SearchBox, SectionHead } from '../ui/common'
import { PostCard } from '../ui/PostCard'

const shortcuts = [
  { key: 'plan', sub: 'servicePlan', icon: Sparkles, to: '/plan', color: 'green' },
  { key: 'mapExplore', sub: 'serviceMap', icon: MapPin, to: '/explore?view=map', color: 'blue' },
  { key: 'replan', sub: 'serviceReplan', icon: Route, to: '/trips?view=replan', color: 'orange' },
  { key: 'community', sub: 'serviceCommunity', icon: UsersRound, to: '/community', color: 'purple' },
]
export default function Home() {
  const { t, places, runtime } = useApp()
  const [query, setQuery] = useState('')
  const nav = useNavigate()
  const popular = useRemote<Results<Post>>('/community?sort=popular')
  const seongsan = places.find(place => place.state === 'verified' && place.names.ko === '성산일출봉')
  const mapShortcut = runtime?.mapKey ? '/explore?catalog=verified&view=map' : '/explore?view=map'
  const heroPlace = runtime?.production ? seongsan ? '/places/' + seongsan.id : '/explore?catalog=verified' : '/places/seongsan'
  return <div className="shell home">
    <section className="hero">
      <img className="hero-image" src={photo('east')} srcSet={photo('east-800') + ' 800w, ' + photo('east-1200') + ' 1200w, ' + photo('east') + ' 1920w'}
        sizes="(max-width: 600px) calc(100vw - 28px), (max-width: 900px) calc(100vw - 36px), 1264px" alt={t('heroPhoto')} fetchPriority="high"/>
      <div className="hero-shade"/>
      <div className="hero-copy">
        <p className="hero-kicker"><Compass size={16}/>{t('heroKicker')}</p>
        <h1>{t('heroTitle')}<br/><span>{t('heroAccent')}</span></h1>
        <p className="hero-description">{t('heroDescription')}</p>
        <div className="hero-actions">
          <Link className="button hero-primary" to="/plan"><Sparkles size={18}/>{t('startPlan')}<Arrow/></Link>
          <Link className="button hero-secondary" to="/trips/new"><CalendarDays size={17}/>{t('manual')}</Link>
        </div>
      </div>
      <Link className="hero-location" to={heroPlace}><MapPin size={15}/>{t('heroPhoto')}<MoveUpRight size={14}/></Link>
    </section>

    <div className="hero-search">
      <SearchBox label={t('search')} value={query} change={setQuery} placeholder={t('searchPlaceholder')}
        submit={event => { event.preventDefault(); nav('/explore?q=' + encodeURIComponent(query.trim())) }}/>
      <div className="suggestions">{['nature', 'beach', 'cafe'].map(key => <Link key={key} to={'/explore?tag=' + key}>#{t(key)}</Link>)}</div>
    </div>

    <section aria-label={t('serviceTitle')} className="shortcut-grid">
      {shortcuts.map(({ key, sub, icon: Icon, to, color }) => <Link key={key} to={key === 'mapExplore' ? mapShortcut : to} className="shortcut">
        <span className={'shortcut-icon ' + color}><Icon size={22} strokeWidth={1.8}/></span><div><strong>{t(key)}</strong><span>{t(sub)}{key === 'mapExplore' && ' · ' + t(runtime?.mapKey ? 'mapKakao' : 'diagram')}</span></div><Arrow/>
      </Link>)}
    </section>

    <div className="verified-entry">
      <div><strong>{t('verifiedCatalogTitle')}</strong><p>{t('verifiedCatalogHelp')}</p></div>
      <div className="actions"><Link className="button secondary small" to="/explore?catalog=verified">{t('verifiedBrowse')}<Arrow/></Link>
        <Link className="button primary small" to="/plan?catalog=verified">{t('verifiedPlan')}</Link></div>
    </div>
    <section className="home-section">
      <SectionHead title={t('regionTitle')} action={<Link className="text-link" to="/explore">{t('allPlaces')}<Arrow/></Link>}>{t('regionIntro')}</SectionHead>
      <div className="region-grid">{regions.map(region => <Link key={region} className={'region-card ' + region} to={'/explore?region=' + region}>
        <img src={photo(region === 'east' ? 'east-800' : region)} alt="" loading="lazy"/><span className="region-shade"/><span className="region-copy"><strong>{t(region)}</strong><span>{t(region + 'Desc')}</span></span><span className="region-arrow"><MoveUpRight size={18}/></span>
      </Link>)}</div>
      <div className="season-links"><span>{t('seasonTitle')}</span>{['spring', 'summer', 'autumn', 'winter'].map(key => <Link className="pill" key={key} to={'/explore?season=' + key}>{t(key)}</Link>)}</div>
    </section>

    <section className="home-section">
      <SectionHead title={t('sharedTitle')} action={<Link className="text-link" to="/community">{t('viewAll')}<Arrow/></Link>}>{t('sharedIntro')}</SectionHead>
      <RemoteBlock remote={popular}>{data => data.items.length ? <div className="grid three">{data.items.slice(0, 3).map(post => <PostCard key={post.id} post={post} refresh={popular.refresh}/>)}</div> : <p className="muted">{t('noResults')}</p>}</RemoteBlock>
    </section>

    <section className="home-data">
      {[['weather', 'https://www.weather.go.kr/w/index.do', CloudSun], ['tourism', 'https://www.data.go.kr/data/15084198/fileData.do', Binoculars]].map(([key, url, Glyph]) => {
        const Icon = Glyph as typeof CloudSun
        return <article className="data-card" key={String(key)}><span className="shortcut-icon green"><Icon size={23}/></span>
          <div><h3>{t(String(key))}</h3><Badge>{t(key === 'tourism' ? 'verifiedOfficial' : 'unconnected')}</Badge></div><a className="text-link" href={String(url)} target="_blank" rel="noreferrer">{t('official')}<MoveUpRight size={16}/></a></article>
      })}
    </section>
  </div>
}

import { useState } from 'react'
import { Compass, MapPin, MoveUpRight, Sparkles } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../app/state'
import { useRemote, type Results } from '../app/api'
import type { Post } from '../domain/model'
import { regions } from '../domain/catalog'
import { Alert, Arrow, Load, photo, SearchBox, SectionHead } from '../ui/common'
import { PostCard } from '../ui/PostCard'

export default function Home() {
  const { t, places, runtime } = useApp()
  const [query, setQuery] = useState('')
  const nav = useNavigate()
  const popular = useRemote<Results<Post>>('/community?sort=popular')
  const seongsan = places.find(place => place.state === 'verified' && place.names.ko === '성산일출봉')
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
          <Link className="button hero-primary" to="/plan"><Sparkles size={18}/>{t('makeTrip')}<Arrow/></Link>
          <Link className="hero-manual" to="/trips/new">{t('manual')}</Link>
        </div>
      </div>
      <Link className="hero-location" to={heroPlace}><MapPin size={15}/>{t('heroPhoto')}<MoveUpRight size={14}/></Link>
    </section>

    <div className="hero-search">
      <SearchBox label={t('search')} value={query} change={setQuery} placeholder={t('searchPlaceholder')}
        submit={event => { event.preventDefault(); nav('/explore?q=' + encodeURIComponent(query.trim())) }}/>
      <div className="suggestions">{['nature', 'beach', 'cafe'].map(key => <Link key={key} to={'/explore?tag=' + key}>#{t(key)}</Link>)}</div>
    </div>

    <section className="home-section">
      <SectionHead title={t('regionTitle')} action={<Link className="text-link" to="/explore">{t('allPlaces')}<Arrow/></Link>}></SectionHead>
      <div className="region-grid">{regions.map(region => <Link key={region} className={'region-card ' + region} to={'/explore?region=' + region}>
        <img src={photo(region === 'east' ? 'east-800' : region)} alt="" loading="lazy"/><span className="region-shade"/><span className="region-copy"><strong>{t(region)}</strong></span><span className="region-arrow"><MoveUpRight size={18}/></span>
      </Link>)}</div>
      <div className="season-links"><span>{t('seasonTitle')}</span>{['spring', 'summer', 'autumn', 'winter'].map(key => <Link className="pill" key={key} to={'/explore?season=' + key}>{t(key)}</Link>)}</div>
    </section>

    <div className="home-trip-links actions">
      <Link className="text-link" to="/trips?view=replan">{t('replanSaved')}<Arrow/></Link>
    </div>
    {popular.error ? <Alert retry={popular.refresh}>{t('sharedLoadFailed')}</Alert>
      : popular.loading && !popular.data ? <Load/>
      : !!popular.data?.items.length && <section className="home-section">
        <SectionHead title={t('sharedTitle')} action={<Link className="text-link" to="/community">{t('viewAll')}<Arrow/></Link>}/>
        <div className="grid three">{popular.data.items.slice(0, 3).map(post => <PostCard key={post.id} post={post} refresh={popular.refresh}/>)}</div>
      </section>}
  </div>
}

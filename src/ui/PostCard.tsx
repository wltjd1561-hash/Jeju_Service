import { useEffect, useState } from 'react'
import { Bookmark, CalendarDays, MapPin, Star, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../app/api'
import { useApp } from '../app/state'
import type { Post } from '../domain/model'
import { byPlace } from '../domain/catalog'
import { Badge, IconButton, photo, placeName } from './common'

export function PostCard({ post, refresh, linkState }: { post: Post; refresh: () => void; linkState?: { communitySearch: string } }) {
  const { t, places, locale, requireUser, notify } = useApp()
  const [saved, setSaved] = useState(post.saved)
  const [busy, setBusy] = useState(false)
  useEffect(() => setSaved(post.saved), [post.saved])
  const cover = post.snapshot.regions[0] ?? 'east'
  const stops = [...new Set(post.snapshot.days.flatMap(day => day.flatMap(item => item.place ? [item.place] : [])))].slice(0, 3)
  const map = byPlace(places)
  return <article className="card post-card">
    <div className="post-cover">
      <Link className="image-link" to={'/community/' + post.id} state={linkState} aria-label={post.title}><img src={photo(cover === 'east' ? 'east-800' : cover)} alt="" loading="lazy"/></Link>
      <div className="post-badges"><Badge tone={post.fixture ? 'amber' : 'green'}>{t(post.fixture ? 'demo' : 'communityPost')}</Badge></div>
      <div className="post-save"><IconButton label={t(saved ? 'saved' : 'save')} pressed={saved} disabled={busy} onClick={async () => {
        if (!requireUser()) return
        setBusy(true)
        try {
          await api('/community/' + post.id + '/save', 'PUT', { enabled: !saved })
          setSaved(!saved); refresh()
        } catch (error) { notify(t((error as { code: string }).code)) }
        finally { setBusy(false) }
      }}><Bookmark size={19} fill={saved ? 'currentColor' : 'none'}/></IconButton></div>
    </div>
    <div className="card-body">
      <div className="card-meta"><span><MapPin size={14}/>{t(cover)}</span><span><CalendarDays size={14}/>{post.snapshot.days.length} {t('days')}</span><span><Users size={14}/>{t(post.snapshot.party)}</span></div>
      <h3><Link to={'/community/' + post.id} state={linkState}>{post.title}</Link></h3>
      <p className="stop-summary">{stops.map(id => placeName(map.get(id), locale)).filter(Boolean).join(' → ') || post.description}</p>
      <div className="card-meta post-meta"><span>{post.nickname}</span><span><Star size={15} className="rating-star"/>{post.rating === null ? t('noReview') : post.rating.toFixed(1) + ' (' + post.reviewCount + ')'}</span></div>
    </div>
  </article>
}

import { useEffect, useState } from 'react'
import { ArrowLeft, Bookmark, Flag, Heart, MessageCircle, Send, Star } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { analyticsSession, api, useRemote, type Results } from '../app/api'
import { useApp } from '../app/state'
import { modes, parties, regions, themes, type Post, type PostDetail, type Rating, type Snapshot, type Trip } from '../domain/model'
import { byPlace, snapshot } from '../domain/planning'
import { Alert, Arrow, Badge, Check, Confirm, Empty, Field, Load, LocalDate, Modal, Money, PageHead, Pagination, Pills,
  RemoteBlock, SearchBox, Select } from '../ui/common'
import { PostCard } from '../ui/PostCard'
import { PublicItinerary } from '../ui/itinerary'


export default function Community() {
  const { t, user } = useApp()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const [search, setSearch] = useState(q)
  const [composing, setComposing] = useState(false)
  useEffect(() => setSearch(q), [q])
  useEffect(() => {
    if (search === q || composing) return
    const timeout = setTimeout(() => setParams(old => {
      const next = new URLSearchParams(old)
      if (search.trim()) next.set('q', search.trim())
      else next.delete('q')
      next.delete('page')
      return next
    }, { replace: true }), 320)
    return () => clearTimeout(timeout)
  }, [q, search, composing, setParams])
  const remote = useRemote<Results<Post>>('/community?' + params.toString())
  const back = useLocation().search
  const filtered = ['q', 'region', 'party', 'mode', 'tag', 'days', 'page'].some(key => params.has(key)) || params.get('sort') === 'saved'
  const all = useRemote<Results<Post>>(filtered ? '/community' : null)
  const hasPosts = Boolean(remote.data?.total || (filtered && all.data?.total))
  function change(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key !== 'page') next.delete('page')
    setParams(next)
  }
  return <div className="shell page">
    <PageHead title={t('community')} actions={hasPosts && <Link className="button primary" to="/community/new"><Send size={17}/>{t('publish')}</Link>}>
      {t('sharedIntro')}
    </PageHead>
    {hasPosts && <><div className="card filter-box">
      <SearchBox label={t('search')} value={search} change={setSearch} onComposition={setComposing}/>
      <div className="filter-row">
        {([['region', regions], ['party', parties], ['mode', modes], ['tag', themes], ['days', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14']]] as const).map(([key, values]) =>
          <Select label={t(key === 'tag' ? 'theme' : key)} key={key} options={values} empty={t('all')} value={params.get(key) ?? ''} onChange={value => change(key, value)}/>)}
        <Select label={t('results')} options={['latest', 'popular', 'rating', 'saved']} value={params.get('sort') ?? 'latest'} onChange={value => change('sort', value)}/>
        <button className="text-button" onClick={() => { setSearch(''); setParams({}) }}>{t('clear')}</button>
      </div>
    </div>
    <div className="results-bar"><strong>{t('results')} {remote.data?.total ?? '—'}</strong><span className="muted">{t('popularRule')}</span></div></>}
    <RemoteBlock remote={remote}>{data => <>
      {data.items.length > 0 ? <div className="grid three">{data.items.map(post => <PostCard key={post.id} post={post} refresh={remote.refresh} linkState={{ communitySearch: back }}/>)}</div>
        : filtered && all.error ? <Alert retry={all.refresh}>{t(all.error)}</Alert>
        : filtered && !all.data ? <Load/>
        : hasPosts ? <Empty action={<button className="button secondary" onClick={() => { setSearch(''); setParams({}) }}>{t('clear')}</button>}>
          {t('noResults')}
        </Empty> : <Empty action={<div className="actions">
          <Link className="button primary" to={user ? '/community/new' : '/trips'}>{t(user ? 'publish' : 'savedTrips')}<Arrow/></Link>
          <Link className="button secondary" to="/plan">{t('makeTrip')}<Arrow/></Link>
        </div>}>{t('communityFirstPost')}</Empty>}
      <Pagination data={data} page={Number(params.get('page') || '1')} setPage={value => change('page', String(value))}/>
    </>}</RemoteBlock>
  </div>
}

type PostFields = Pick<Post, 'title' | 'description' | 'tags' | 'travelled'>
function PublishFields({ value, change }: { value: PostFields; change: (value: PostFields) => void }) {
  const { t } = useApp()
  return <div className="form-stack">
    <Field label={t('title')}><input required maxLength={100} value={value.title} onChange={e => change({ ...value, title: e.target.value })}/></Field>
    <Field label={t('postDescription')}><textarea required maxLength={500} value={value.description} onChange={e => change({ ...value, description: e.target.value })}/></Field>
    <fieldset><legend>{t('theme')}</legend><Pills label={t('theme')} active={value.tags} choices={themes} toggle={key => {
      const tag = key as PostFields['tags'][number]
      change({ ...value, tags: value.tags.includes(tag) ? value.tags.filter(value => value !== tag)
        : value.tags.length >= 5 ? value.tags : [...value.tags, tag] })
    }}/></fieldset>
    <Check label={t('selfReported')} checked={value.travelled} onChange={travelled => change({ ...value, travelled })}/>
  </div>
}
export function Publish() {
  const { t, user, sessionLoading } = useApp()
  const [params] = useSearchParams()
  const trips = useRemote<Trip[]>(user ? '/trips' : null)
  const requestedTrip = params.get('trip')
  return <div className="shell page">
    <Link className="text-link back-link" to="/community"><ArrowLeft size={18}/>{t('community')}</Link>
    <PageHead title={t('publish')}>{t('sharePreview')}</PageHead>
    {!user && !sessionLoading && <Empty action={<Link className="button primary" to="/login" state={{ back: '/community/new?' + params.toString() }}>{t('login')}</Link>}>{t('loginToContinue')}</Empty>}
    {sessionLoading && <Load/>}
    {user && <RemoteBlock remote={trips}>{data => {
      const initialTrip = requestedTrip === null ? data[0] : data.find(trip => trip.id === requestedTrip)
      if (initialTrip) return <PublishForm key={requestedTrip ?? ''} trips={data} initialTrip={initialTrip}/>
      return requestedTrip !== null
        ? <Empty action={<Link className="button primary" to="/trips">{t('trips')}</Link>}>{t('notFound')}</Empty>
        : <Empty action={<div className="actions">
          <Link className="button primary" to="/trips">{t('trips')}</Link>
          <Link className="button secondary" to="/plan">{t('makeTrip')}</Link>
        </div>}>{t('publishNeedsSavedTrip')}</Empty>
    }}</RemoteBlock>}
  </div>
}
function PublishForm({ trips, initialTrip }: { trips: Trip[]; initialTrip: Trip }) {
  const { t, places, notify } = useApp()
  const nav = useNavigate()
  const [trip, setTrip] = useState(initialTrip)
  const [value, setValue] = useState<PostFields>({ title: trip.title, description: '', tags: trip.prefs.interests, travelled: false })
  const [selected, setSelected] = useState(trip.days.map((_, index) => index))
  const [key] = useState(() => crypto.randomUUID())
  const [preview, setPreview] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <>
    <form className="card panel narrow form-stack" onSubmit={event => {
      event.preventDefault()
      if (!selected.length || !selected.some(i => trip.days[i].items.some(item => item.place && item.visit !== 'skipped'))) { setError('noPlan'); return }
      setError('')
      setPreview({ ...snapshot(trip, byPlace(places), selected), title: value.title })
    }}>
      <Alert>{error ? t(error) : ''}</Alert>
      <Select label={t('trips')} value={trip.id} options={trips.map(item => [item.id, item.title])} onChange={id => {
        const next = trips.find(item => item.id === id)!
        setTrip(next); setSelected(next.days.map((_, i) => i)); setValue({ ...value, title: next.title, tags: next.prefs.interests })
      }}/>
      <PublishFields value={value} change={setValue}/>
      <fieldset><legend>{t('timeline')}</legend>{trip.days.map((day, index) => <Check key={day.date} label={day.date} checked={selected.includes(index)}
        onChange={checked => setSelected(checked ? [...selected, index] : selected.filter(i => i !== index))}/>)}</fieldset>
      <div className="form-actions"><button className="button primary">{t('publishPreview')}<Arrow/></button></div>
    </form>
    {preview && <Modal title={t('publishPreview')} onClose={() => setPreview(null)}>
      <h3>{preview.title}</h3><p>{value.description}</p><p className="muted">{t('sharePreview')}</p>
      <Alert>{error ? t(error) : ''}</Alert><PublicItinerary snapshot={preview}/>
      <div className="form-actions"><button className="button secondary" onClick={() => setPreview(null)}>{t('cancel')}</button>
        <button className="button primary" disabled={busy} onClick={async () => {
          setBusy(true); setError('')
          try {
            const result = await api<{ id: string }>('/community', 'POST', { ...value, trip: trip.id, selected, key })
            notify(t('success')); nav('/community/' + result.id)
          } catch (error) { setError((error as { code: string }).code) }
          finally { setBusy(false) }
        }}><Send size={17}/>{t('publish')}</button></div>
    </Modal>}
  </>
}

export function CommunityDetail() {
  const { id } = useParams()
  const state = useLocation().state as { communitySearch?: string } | null
  const back = state?.communitySearch?.startsWith('?') ? state.communitySearch : ''
  const { user, t } = useApp()
  const data = useRemote<PostDetail>('/community/' + id + (user ? '?viewer=member' : ''))
  const visibleId = data.data?.id
  useEffect(() => {
    const session = analyticsSession()
    if (session && visibleId && visibleId === id) void api('/community/' + id + '/view', 'POST', { session }).catch(() => undefined)
  }, [visibleId, id])
  return <div className="shell page">
    <Link className="text-link back-link" to={'/community' + back}><ArrowLeft size={17}/>{t('community')}</Link>
    <RemoteBlock remote={data}>{post => <PostPage post={post} refresh={data.refresh} key={post.id}/>}</RemoteBlock>
  </div>
}
function PostPage({ post, refresh }: { post: PostDetail; refresh: () => void }) {
  const { t, user, requireUser, notify, runtime } = useApp()
  const nav = useNavigate()
  const [modal, setModal] = useState<'report' | 'review' | 'edit' | 'import' | null>(null)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const [reason, setReason] = useState('spam')
  const [comment, setComment] = useState('')
  const [commentId, setCommentId] = useState(() => crypto.randomUUID())
  const [key] = useState(() => crypto.randomUUID())
  const [fields, setFields] = useState<PostFields>(post)
  const own = user?.id === post.authorId
  const myReview = post.reviews.find(review => review.authorId === user?.id)
  const base = '/community/' + post.id
  function open(value: typeof modal) {
    if (!requireUser()) return
    setError(''); setModal(value)
  }
  async function action(path: string, method: string, body?: unknown, after?: () => void, message = 'success') {
    if (!requireUser()) return
    setError(''); setWorking(true)
    try {
      await api(path, method, body)
      after?.(); refresh(); notify(t(message))
    } catch (error) { setError((error as { code: string }).code) }
    finally { setWorking(false) }
  }
  return <>
    <PageHead title={post.title} eyebrow={<Badge tone={post.fixture ? 'amber' : 'green'}>{t(post.fixture ? 'demo' : 'communityPost')}</Badge>} actions={<button className="button primary" onClick={() => open('import')}><Bookmark size={18}/>{t('copyTrip')}</button>}>
      {post.description}
    </PageHead>
    <div className="post-info card panel">
      <div className="post-info-body"><strong>{post.nickname}</strong><LocalDate value={post.created}/><span>{t(post.travelled ? 'selfReported' : 'planOnly')}</span>
        <span>{t(post.snapshot.party)} · {t(post.snapshot.mode)}</span>
        <span>{post.snapshot.regions.map(t).join(' · ')}</span><span>{t('partial')} <Money amount={post.snapshot.cost}/> · {t('estimated')}</span></div>
      <div className="actions">
        <button className="button secondary small" disabled={working} aria-pressed={post.liked}
          onClick={() => void action(base + '/like', 'PUT', { enabled: !post.liked })}><Heart size={17} fill={post.liked ? 'currentColor' : 'none'}/>{t('like')} {post.likes}</button>
        <button className="button secondary small" disabled={working} aria-pressed={post.saved}
          onClick={() => void action(base + '/save', 'PUT', { enabled: !post.saved })}><Bookmark size={16} fill={post.saved ? 'currentColor' : 'none'}/>{t('save')} {post.saves}</button>
        {post.reportStatus ? <Badge tone="amber">{t(post.reportStatus === 'open' ? 'reported' : 'reportResolved')}</Badge>
          : <button className="button secondary small" onClick={() => open('report')}><Flag size={16}/>{t('report')}</button>}
        {own && <><button className="button secondary small" onClick={() => { setFields(post); open('edit') }}>{t('edit')}</button>
          <Confirm label={t('remove')} run={() => void action(base, 'DELETE', undefined, () => nav('/community'))}/></>}
      </div>
    </div>
    {!modal && <Alert>{error ? t(error) : ''}</Alert>}
    <PublicItinerary snapshot={post.snapshot}/>
    <section className="home-section">
      <div className="section-head"><div><h2>{t('review')} <span className="inline-rating"><Star size={17}/>{post.rating === null ? t('noReview') : post.rating.toFixed(1) + ' · ' + post.reviewCount}</span></h2></div>
        <button className="button secondary" onClick={() => open('review')}><Star size={17}/>{t(myReview ? 'reviewEdit' : 'reviewWrite')}</button></div>
      <div className="stack">
        {!post.reviews.length && <Empty>{t('noReview')}</Empty>}
        {post.reviews.map(review => <article className="card panel review-card" key={review.authorId}>
          <div className="card-meta"><strong>{review.nickname}</strong><span><Star size={15} className="rating-star"/>{review.satisfaction}/5</span>
            <Badge tone="amber">{t(review.fixture ? 'demoReview' : runtime?.production ? 'travelerReview' : 'demo')}</Badge>
            <span>{t(review.travelled ? 'selfReported' : 'planOnly')}</span><LocalDate value={review.created}/></div>
          <p>{review.text}</p><div className="card-meta">
            {review.convenience && <span>{t('convenience')} {review.convenience}/5</span>}
            {review.driving && <span>{t('drivingDifficulty')} {review.driving}/5</span>}
            {review.pace && <span>{t('ease')} {review.pace}/5</span>}
            {review.value && <span>{t('value')} {review.value}/5</span>}
            {review.minutes && <span>{t('actual')} {review.minutes}</span>}
            {review.party && <span>{t('recommendedParty')} {t(review.party)}</span>}
          </div>
        </article>)}
      </div>
    </section>
    <section className="card panel comments">
      <h2>{t('comments')} {post.comments.length}</h2>
      {post.comments.map(item => <article className="comment" key={item.id}>
        <div><strong>{item.nickname}</strong> <LocalDate value={item.created}/><p>{item.body}</p></div>
        {item.authorId === user?.id && <Confirm label={t('remove')} run={() => void action(base + '/comments/' + item.id, 'DELETE')}/>}
      </article>)}
      <form className="comment-form" onSubmit={event => {
        event.preventDefault()
        void action(base + '/comments', 'POST', { id: commentId, body: comment }, () => { setComment(''); setCommentId(crypto.randomUUID()) })
      }}><Field label={t('comment')}><textarea maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} required/></Field>
        <button className="button primary" disabled={working}><MessageCircle size={16}/>{t('comment')}</button></form>
    </section>
    {modal === 'report' && <Modal title={t('report')} onClose={() => setModal(null)}>
      <Alert>{error ? t(error) : ''}</Alert>
      <Select label={t('reportReason')} value={reason} options={['privacy', 'spam', 'abuse', 'falseInfo', 'other']} onChange={setReason}/>
      <div className="form-actions"><button className="button primary" disabled={working}
        onClick={() => void action('/reports', 'POST', { post: post.id, reason }, () => setModal(null), 'reportDone')}>{t('report')}</button></div>
    </Modal>}
    {modal === 'review' && <ReviewModal initial={myReview} car={post.snapshot.mode === 'car'} close={() => setModal(null)} busy={working} error={error}
      submit={value => void action(base + '/reviews', 'PUT', value, () => setModal(null))}
      remove={myReview ? () => void action(base + '/reviews', 'DELETE', undefined, () => setModal(null)) : undefined}/>}
    {modal === 'edit' && <Modal title={t('edit')} onClose={() => setModal(null)}><Alert>{error ? t(error) : ''}</Alert>
      <form onSubmit={event => { event.preventDefault(); void action(base, 'PATCH', fields, () => setModal(null)) }}>
        <PublishFields value={fields} change={setFields}/><div className="form-actions"><button className="button primary" disabled={working}>{t('save')}</button></div></form>
    </Modal>}
    {modal === 'import' && <Modal title={t('copyTrip')} onClose={() => setModal(null)}>
      <Alert>{error ? t(error) : ''}</Alert><p>{t('importedDate')}</p>
      <div className="form-actions"><button className="button primary" disabled={working} onClick={async () => {
        setWorking(true); setError('')
        try {
          const trip = await api<Trip>(base + '/import', 'POST', { key, session: analyticsSession() })
          nav('/trips/' + trip.id); notify(t('tripSaved'))
        } catch (error) { setError((error as { code: string }).code) }
        finally { setWorking(false) }
      }}>{t('copyTrip')}</button></div>
    </Modal>}
  </>
}
const initialReview: Rating = { satisfaction: 5, convenience: null, driving: null, pace: null, value: null,
  minutes: null, party: null, travelled: false, text: '' }
function ReviewModal({ initial, car, close, busy, error, submit, remove }: {
  initial?: Rating; car: boolean; close: () => void; busy: boolean; error: string; submit: (rating: Rating) => void; remove?: () => void
}) {
  const { t } = useApp()
  const [value, change] = useState<Rating>(initial ?? initialReview)
  const keys = ['satisfaction', 'convenience', ...(car ? ['driving'] : []), 'pace', 'value'] as const
  const scoreOptions = ['1', '2', '3', '4', '5']
  return <Modal title={t(initial ? 'reviewEdit' : 'reviewWrite')} onClose={close}>
    <Alert>{error ? t(error) : ''}</Alert>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); submit(value) }}>
      <div className="form-grid">{keys.map(field => {
        const key = field as 'satisfaction' | 'convenience' | 'driving' | 'pace' | 'value'
        return <Select label={t(key === 'pace' ? 'ease' : key === 'driving' ? 'drivingDifficulty' : key)} value={value[key]?.toString() ?? ''}
          key={key} options={scoreOptions} empty={key === 'satisfaction' ? undefined : t('optional')}
          onChange={score => change({ ...value, [key]: score === '' ? null : Number(score) })}/>
      })}
        <Field label={t('actual')}><input type="number" min={1} max={20000} value={value.minutes ?? ''} onChange={e => change({ ...value, minutes: e.target.value ? Number(e.target.value) : null })}/></Field>
        <Select label={t('recommendedParty')} value={value.party ?? ''} options={parties} empty={t('optional')}
          onChange={value1 => change({ ...value, party: value1 ? value1 as Rating['party'] : null })}/>
      </div>
      <Field label={t('reviewText')}><textarea value={value.text} required maxLength={2000} onChange={e => change({ ...value, text: e.target.value })}/></Field>
      <Check label={t('selfReported')} checked={value.travelled} onChange={travelled => change({ ...value, travelled })}/>
      <div className="form-actions"><button className="button primary" disabled={busy}>{t('save')}</button></div>
    </form>
    {remove && <Confirm label={t('remove')} run={remove}/>}
  </Modal>
}

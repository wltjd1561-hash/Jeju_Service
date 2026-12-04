import { z } from 'zod'
import { localDate, regions, parties, type Post, type Review, type TourismStat } from '../domain/model'
import { algorithm, weights } from '../domain/planning'
import { parse, type Store } from './store'

export const filters = z.object({
  start: z.iso.date().optional(), end: z.iso.date().optional(), region: z.enum(['', ...regions]).default(''),
  party: z.enum(['', ...parties]).default(''), mode: z.enum(['demo', 'official']).default('demo'),
  source: z.string().max(150).default(''),
})
type EventData = { view?: string; party?: string; days?: number; mode?: string; interests?: string[]; regions?: string[]; minutes?: number; km?: number }
export function analytics(store: Store, filter: z.infer<typeof filters>) {
  const within = (value: string) => {
    const day = localDate(new Date(value))
    return (!filter.start || day >= filter.start) && (!filter.end || day <= filter.end)
  }
  const matches = (data: EventData) => (!filter.region || data.regions?.includes(filter.region))
    && (!filter.party || data.party === filter.party)
  const official = store.all('SELECT document FROM stats').map(row => parse<TourismStat>(row.document))
    .filter(stat => (!filter.region || stat.region === filter.region) && (!filter.start || stat.start >= filter.start)
      && (!filter.end || stat.end <= filter.end) && (!filter.source || stat.agency === filter.source))
  const posts = filter.mode === 'demo' ? store.posts().filter(post =>
    within(post.created) && matches({ party: post.snapshot.party, regions: post.snapshot.regions })) : []
  const reviews = posts.flatMap((post: Post) => store.reviews(post.id)
    .filter((review: Review) => review.authorId !== post.authorId && within(review.created)))
  const events = filter.mode === 'demo' ? store.all('SELECT key,type,ref,document,created FROM events').filter(row => within(String(row.created))) : []
  const selected = events.filter(row => matches(parse<EventData>(row.document)))
  const counts = (type: string, rows = selected) => new Set(rows.filter(row => row.type === type).map(row => row.ref))
  const created = counts('generate')
  const generated = selected.filter(row => row.type === 'generate').map(row => parse<EventData>(row.document))
  const proposals = counts('replan')
  const grouped = (getter: (data: EventData) => string[]) => {
    const counts = new Map<string, { occurrences: number; runs: number }>()
    for (const data of generated) {
      const values = getter(data)
      for (const key of new Set(values)) {
        const count = counts.get(key) ?? { occurrences: 0, runs: 0 }
        count.occurrences += values.filter(item => item === key).length
        count.runs += 1
        counts.set(key, count)
      }
    }
    return [...counts].map(([key, n]) => ({ key, n: n.runs >= 5 ? n.occurrences : null }))
  }
  const mean = (values: (number | null)[]) => {
    const numeric = values.filter(value => value !== null)
    return { n: numeric.length, value: numeric.length >= 5 ? numeric.reduce((a, b) => a + b, 0) / numeric.length : null }
  }
  const saved = counts('planSaved', events)
  const applied = counts('apply', events)
  const validPosts = new Set(store.posts().map(post => post.id))
  const views = new Set(selected.filter(row => row.type === 'postView' && validPosts.has(String(row.ref))).map(row => row.key))
  const imported = new Set(selected.filter(row => row.type === 'postImport').map(row => parse<EventData>(row.document).view ?? ''))
  const ratio = (denominator: Set<Cell>, numerator: Set<Cell>) => ({
    n: denominator.size, value: denominator.size >= 5 ? [...denominator].filter(id => numerator.has(id)).length / denominator.size : null,
  })
  return {
    official, totals: {
      trips: selected.filter(row => row.type === 'trip').length, posts: posts.length, reviews: reviews.length,
      likes: posts.reduce((sum, post) => sum + post.likes, 0), imports: posts.reduce((sum, post) => sum + post.imports, 0),
      generated: created.size, proposals: proposals.size, satisfaction: mean(reviews.map(review => review.satisfaction)),
      saved: ratio(created, saved), applied: ratio(proposals, applied), imported: ratio(views, imported),
    },
    groups: { regions: grouped(p => p.regions ?? []), parties: grouped(p => p.party ? [p.party] : []),
      modes: grouped(p => p.mode ? [p.mode] : []), themes: grouped(p => p.interests ?? []),
      lengths: grouped(p => p.days ? [String(p.days)] : []),
    },
    quality: { convenience: mean(reviews.map(review => review.convenience)), driving: mean(reviews.map(review => review.driving)),
      pace: mean(reviews.map(review => review.pace)), reviewMinutes: mean(reviews.map(review => review.minutes)),
      plannedMinutes: mean(generated.map(item => item.minutes ?? null)), distance: mean(generated.map(item => item.km ?? null)) },
    algorithm, weights, generatedAt: new Date().toISOString(),
  }
}
type Cell = string | number | bigint | null | Uint8Array

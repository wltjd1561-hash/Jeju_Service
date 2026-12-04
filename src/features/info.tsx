import { ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import { credits, officialSources, photoSource } from '../app/credits'
import { useApp } from '../app/state'
import { Badge, PageHead, photo } from '../ui/common'

export default function Info({ page }: { page: 'about' | 'sources' | 'privacy' | 'terms' }) {
  const { t, runtime } = useApp()
  return <div className="shell page">
    <PageHead title={t(page)} eyebrow="JEJU:ON">{t(page === 'sources' ? 'sourceScope2' : 'prototype')}</PageHead>
    {page === 'sources' ? <>
      <section className="card panel">
        <div className="actions"><Badge tone="amber">{t('demo')}</Badge><Badge>{t('estimated')}</Badge><Badge>{t('unknown')}</Badge></div>
        <p>{t('placeNotice')}</p><p>{t('diagramNote')}</p><p>{t('verifiedOnly')}</p>
        <div className="table-wrap"><table><thead><tr><th>{t('sources')}</th><th>{t('metrics')}</th><th>{t('linkStatus')}</th></tr></thead>
          <tbody>{officialSources.map(([name, url, type]) => <tr key={url}><td><a className="text-link" href={url} target="_blank" rel="noreferrer">{name}<ExternalLink size={14}/></a></td>
            <td>{t(type === 'statistics' ? 'tourism' : type === 'route' ? 'travel' : type === 'catalog' ? 'place' : type)}</td><td>{t('unconnected')}</td></tr>)}
            <tr><td><a className="text-link" href="https://www.data.go.kr/data/15084198/fileData.do" target="_blank" rel="noreferrer">{t('siteAdmissions')}<ExternalLink size={14}/></a></td>
              <td>2010–2019 · {t('updated')} 2021-06-30</td><td>{t('verifiedOfficial')}</td></tr>
            <tr><td><a className="text-link" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors<ExternalLink size={14}/></a></td>
              <td>ODbL 1.0 · {t('place')}</td><td>{t('verified')}</td></tr>
          </tbody></table></div>
      </section>
      <section className="home-section"><h2>{t('photoCredits')}</h2><div className="grid three">
        {credits.map(item => <article className="card credit-card" key={item.key}><img src={photo(item.key)} alt="" loading="lazy"/>
          <div className="card-body"><h3><a href={photoSource(item.file)} target="_blank" rel="noreferrer">{item.title}</a></h3><p>{item.author}</p>
            <a className="text-link" href={'https://creativecommons.org/licenses/by-sa/' + item.version + '/'}>CC BY-SA {item.version}<ExternalLink size={14}/></a>
            <p className="muted">WebP · resized</p></div></article>)}
      </div></section>
    </> : <article className="card panel narrow readable"><h2>{t(page)}</h2><p>{t(page === 'privacy' && runtime?.production ? 'productionPrivacy' : page + 'Copy')}</p><div className="actions">
      <Link className="text-link" to="/sources">{t('sources')}</Link>
      {page === 'privacy' && <Link className="text-link" to="/account">{t('account')}</Link>}
    </div></article>}
  </div>
}

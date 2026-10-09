import { Link, useParams } from 'react-router-dom'
import { METROS, metroBySlug, metroSlug } from '../lib/data'
import { dumpOptionFor } from '../lib/dumpOptions'
import { FAQ } from '../lib/faq'
import { FAQ_NOTE } from './Landing'
import { buildDirectory } from '../lib/directory'
import { useApp } from '../lib/store'
import { useSeo } from '../lib/seo'
import { Stripe } from '../components/ui'

export default function City() {
  const { slug } = useParams()
  const m = metroBySlug(slug)
  const { state, profile, now } = useApp()
  const name = m ? `${m.city}, ${m.region}` : ''
  useSeo(
    m ? `Junk removal in ${name}: post it, get bids` : 'Junk removal',
    m ? `Need junk, furniture or debris hauled in ${name}? Post photos, local haulers bid, and you pick the winner. Also dumpster rentals and cleanup crews for businesses.` : 'Junk removal',
    {
      noindex: !m,
      jsonLd: m && {
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'Service', name: `Junk removal bidding in ${name}`, serviceType: 'Junk removal marketplace', areaServed: { '@type': 'City', name: m.city }, provider: { '@type': 'Organization', name: 'Junk Junkies' } },
          { '@type': 'FAQPage', mainEntity: FAQ.slice(0, 5).map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
        ],
      },
    },
  )
  if (!m) return <div className="card empty"><h1 className="stencil title">City not found</h1><Link className="btn" to="/">Back home</Link></div>
  const open = state.listings.filter((l) => l.status === 'open' && l.city === m.city && l.region === m.region).length
  const haulers = buildDirectory(profile, state.listings, now).filter((h) => h.states.includes(m.region)).length
  return (
    <div className="city">
      <h1 className="stencil title">Junk removal in {name}</h1>
      <p className="lead">Post photos of what you need hauled, set the most you will pay, and local {m.city} haulers bid it down, and you pick. No phone tag, no waiting for a quote.</p>
      <div className="row gap wrap"><Link className="btn lg" to="/post">Post your junk free</Link><Link className="btn ghost lg" to="/haulers">Find a hauler in {m.region}</Link></div>
      <Stripe />
      <section className="stats">
        <div className="card"><div className="dim xs stencil">OPEN JOBS</div><div className="huge num">{open}</div></div>
        <div className="card"><div className="dim xs stencil">HAULERS IN {m.region}</div><div className="huge num">{haulers}</div></div>
      </section>
      <section>
        <h2 className="stencil">How it works in {m.city}</h2>
        <ol className="steps">
          <li><b>Snap and post.</b> Add a few photos and tell haulers what is there and how to get to it.</li>
          <li><b>Haulers bid.</b> Local haulers compete, and the price drops with every bid.</li>
          <li><b>Pick your hauler.</b> Take the lowest bid when the timer ends, or accept any bid early.</li>
        </ol>
      </section>
      <section>
        <h2 className="stencil">Business jobs and dumpsters in {m.city}</h2>
        <p>Contractors, property managers and offices can post post-construction cleanup, debris removal and recurring cleanouts. Need a container instead? <Link to="/dumpsters">Compare dumpster rental companies</Link> near {m.city}.</p>
      </section>
      {dumpOptionFor(m.id) && <section><h2 className="stencil">Want to dump it yourself?</h2><p>See the <Link to={`/dump-sites/${metroSlug(m)}`}>free dump sites in {m.city}</Link>, who can use them and what to bring.</p></section>}
      <section>
        <h2 className="stencil">Questions</h2>
        {FAQ.slice(0, 5).map((f) => <details key={f.q} className="card faq"><summary>{f.q}</summary><p>{f.a}</p></details>)}
      </section>
      <section>
        <h2 className="stencil">Other cities</h2>
        <nav className="row wrap gap" aria-label="Other cities">{METROS.filter((x) => x.id !== m.id).map((x) => <Link key={x.id} className="chip" to={`/junk-removal/${metroSlug(x)}`}>{x.city}, {x.region}</Link>)}</nav>
      </section>
      <p className="dim xs">{FAQ_NOTE}</p>
    </div>
  )
}

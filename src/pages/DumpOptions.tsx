import { Link, useParams } from 'react-router-dom'
import { metroBySlug, metroSlug } from '../lib/data'
import { dumpOptionFor } from '../lib/dumpOptions'
import { useSeo } from '../lib/seo'
import { Stripe } from '../components/ui'

/** Honest guide to the free or public ways to dump your own junk, with the hauler option as the easy way out. */
export default function DumpOptions() {
  const { slug } = useParams()
  const m = metroBySlug(slug)
  const d = m ? dumpOptionFor(m.id) : undefined
  const name = m ? `${m.city}, ${m.region}` : ''
  useSeo(d ? `Free dump sites in ${m!.city}: rules and locations` : 'Dump sites', d ? `Where ${name} residents can drop off junk themselves, who can use it and what to bring. Not able to haul it? Post it and local haulers bid.` : 'Dump sites', { noindex: !d })
  if (!m || !d) return <div className="card empty"><h1 className="stencil title">Not here yet</h1><p className="dim">We only list cities after reading the official rules.</p><Link className="btn" to="/">Back home</Link></div>
  return (
    <div className="city">
      <h1 className="stencil title">Free dump sites in {m.city}</h1>
      <p className="lead">{d.summary}</p>
      <div className="row gap wrap"><Link className="btn lg" to="/post">Rather not haul it? Post it free</Link><Link className="btn ghost lg" to={`/junk-removal/${metroSlug(m)}`}>Junk removal in {m.city}</Link></div>
      <Stripe />
      <section>
        <h2 className="stencil">{d.title}</h2>
        <ul className="steps">{d.sites.map((s) => <li key={s.name}><b>{s.name}:</b> {s.address}</li>)}</ul>
      </section>
      <section>
        <h2 className="stencil">Rules to know</h2>
        <ul>{d.rules.map((r) => <li key={r}>{r}</li>)}</ul>
      </section>
      <section>
        <h2 className="stencil">What we could not confirm</h2>
        <ul>{d.unconfirmed.map((r) => <li key={r}>{r}</li>)}</ul>
        <p className="dim sm">Rules and hours change. Check the official page before you go, and call 311 if anything is unclear.</p>
      </section>
      <section>
        <h2 className="stencil">When hiring it out makes sense</h2>
        <p>Free sites cost you a truck, your time, lifting, a possible long wait and a limit on visits. If you do not have a truck, are over the limits above, or run a business, post the job. Local haulers bid, and you pick.</p>
      </section>
      <p className="dim xs">Sources: {d.source.map((s, i) => <span key={s.url}>{i ? ', ' : ''}<a href={s.url} rel="noopener noreferrer" target="_blank">{s.label}</a></span>)}. Read on {d.checkedOn}.</p>
    </div>
  )
}

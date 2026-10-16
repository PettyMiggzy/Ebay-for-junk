import { Link } from 'react-router-dom'
import { IS_NATIVE_APP, LAUNCH_FREE } from '../lib/launch'
import { METROS, metroSlug } from '../lib/data'
import { FAQ } from '../lib/faq'
import { DISCLAIMER } from '../lib/legal'
import { Stripe } from '../components/ui'

export const FAQ_NOTE = DISCLAIMER

export default function Landing() {
  return (
    <div className="landing">
      <Stripe />
      <section>
        <h2 className="stencil">How Junk Junkies works</h2>
        <div className="grid3">
          <div className="card"><div className="step-n">1</div><b className="stencil">Post it</b><p className="dim">Snap photos of the junk, set the most you will pay, and choose how long the auction runs.</p></div>
          <div className="card"><div className="step-n">2</div><b className="stencil">Haulers bid it down</b><p className="dim">Local haulers compete in a live countdown. Every bid has to beat the last one.</p></div>
          <div className="card"><div className="step-n">3</div><b className="stencil">You pick</b><p className="dim">Choose from the lowest bids and each hauler's rating, or accept any bid early. If you do not choose, the lowest bid wins.</p></div>
        </div>
      </section>
      <section>
        <h2 className="stencil">Built for everyone who hauls or needs hauling</h2>
        <div className="grid3">
          <div className="card"><b className="stencil">Homeowners</b><p className="dim">Couches, appliances, yard waste, garage cleanouts. Free to post.</p></div>
          <div className="card"><b className="stencil">Haulers</b><p className="dim">Bid on jobs near you{LAUNCH_FREE ? ', free during our launch' : ''}. We never take a cut of the job. {!IS_NATIVE_APP && <Link to="/pricing">See plans</Link>}</p></div>
          <div className="card"><b className="stencil">Businesses</b><p className="dim">Post-construction cleanup and recurring cleanouts, plus a directory of <Link to="/haulers">recommended haulers</Link> by state.</p></div>
          <div className="card"><b className="stencil">Dumpster companies</b><p className="dim">Get your own page with sizes, prices and quote requests. <Link to="/dumpsters">Dumpster rentals</Link></p></div>
          <div className="card"><b className="stencil">USA and Canada</b><p className="dim">Serving major metros on both sides of the border, and growing.</p></div>
          <div className="card"><b className="stencil">No middleman fees</b><p className="dim">Haulers keep the price they win.{!IS_NATIVE_APP && ' Our plans are flat and simple.'}</p></div>
        </div>
      </section>
      <section>
        <h2 className="stencil">Junk removal near you</h2>
        <nav className="row wrap gap" aria-label="Junk removal by city">{METROS.map((m) => <Link key={m.id} className="chip" to={`/junk-removal/${metroSlug(m)}`}>{m.city}, {m.region}</Link>)}</nav>
      </section>
      <section>
        <h2 className="stencil">Questions</h2>
        {FAQ.map((f) => <details key={f.q} className="card faq"><summary>{f.q}</summary><p>{f.a}</p></details>)}
      </section>
    </div>
  )
}

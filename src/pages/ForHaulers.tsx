import { Link } from 'react-router-dom'
import { FeeCompare } from '../components/FeeCompare'
import { IS_NATIVE_APP } from '../lib/launch'
import { LaunchNote, Stripe } from '../components/ui'
import FuelCard from '../components/FuelCard'
import { DISCLAIMER } from '../lib/legal'
import { useSeo } from '../lib/seo'

export default function ForHaulers() {
  useSeo('Junk removal jobs for haulers | Keep what you win', 'Bid on junk removal jobs near you for a flat monthly price. We never take a cut of your jobs. Free while we launch in the USA and Canada.')
  return (
    <div className="landing">
      <section className="center">
        <h1 className="stencil title">Keep what you win.</h1>
        <p className="lead">Bid on junk jobs near you. {IS_NATIVE_APP ? 'Never a cut of your jobs.' : 'One flat price a month, never a cut of your jobs.'}</p>
        <LaunchNote />
        <div className="row gap wrap center"><Link className="btn lg" to="/join?mode=up&role=hauler">Join free</Link><Link className="btn ghost lg" to="/jobs">See jobs now</Link></div>
      </section>
      <Stripe />
      <section>
        <h2 className="stencil">How it works for haulers</h2>
        <div className="grid3">
          <div className="card"><div className="step-n">1</div><b className="stencil">See jobs near you</b><p className="dim">New jobs in your state or province, with photos, the customer's price, the pickup day and what the dump may charge extra for.</p></div>
          <div className="card"><div className="step-n">2</div><b className="stencil">Bid it down</b><p className="dim">Bid under the current low, or hold out for a fair price: if a customer's price is too low you can send them an offer. Some jobs hire the first bid at the customer's auto-hire price.</p></div>
          <div className="card"><div className="step-n">3</div><b className="stencil">Win, call, haul</b><p className="dim">When you win, you get the customer's contact details (their phone if they added one, otherwise their email) and the pickup day. Get paid by the customer directly. We never touch your money.</p></div>
        </div>
      </section>
      {!IS_NATIVE_APP && <FeeCompare />}
      <FuelCard />
      <section>
        <h2 className="stencil">Fair on both sides</h2>
        <div className="grid3">
          <div className="card"><b className="stencil">Real jobs, real prices</b><p className="dim">Bids can never go above the customer's price, and each bid has to beat the last one by at least 2%.</p></div>
          <div className="card"><b className="stencil">No-shows have consequences</b><p className="dim">Customers who skip a pickup get reported too. Three strikes pause an account, on either side.</p></div>
          <div className="card"><b className="stencil">Your profile, your ratings</b><p className="dim">Customers rate you after each job. Good ratings win more jobs.</p></div>
        </div>
      </section>
      <p className="dim xs">{DISCLAIMER}</p>
    </div>
  )
}

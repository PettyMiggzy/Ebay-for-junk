import { useState } from 'react'
import { TIERS } from '../lib/data'
import { money } from '../lib/util'
import { LAUNCH_FREE } from '../lib/launch'

/**
 * A calculator, not a claim about any company. The percentage is the visitor's own number (it starts at 20 only as an example).
 * We found no published commission rate for LoadUp or Angi and Thumbtack charges per lead, so we never name them.
 */
export function FeeCompare() {
  const [earn, setEarn] = useState(4000)
  const [pct, setPct] = useState(20)
  const cut = Math.round((earn * pct) / 100)
  const plans = (['hauler', 'pro', 'crew'] as const).map((t) => ({ t, name: TIERS[t].name, price: TIERS[t].price }))
  return (
    <section className="card feecompare" aria-label="Flat fee compared with a cut of every job">
      <h2 className="stencil">A flat fee, not a cut of your jobs</h2>
      <p className="dim">Move the sliders to see what a platform that keeps a percentage of every job would cost you, next to a flat monthly plan.</p>
      <label className="fl">You make in a month: <b>{money(earn)}</b>
        <input type="range" min={500} max={20000} step={500} value={earn} onChange={(e) => setEarn(Number(e.target.value))} aria-label="Money you make in a month" />
      </label>
      <label className="fl">A platform keeps: <b>{pct}%</b> of each job
        <input type="range" min={5} max={30} step={1} value={pct} onChange={(e) => setPct(Number(e.target.value))} aria-label="Percentage a platform keeps" />
      </label>
      <div className="fc-grid">
        <div className="card fc-cut"><div className="dim xs stencil">A {pct}% CUT COSTS YOU</div><div className="huge num">{money(cut)}</div><div className="dim sm">You keep {money(earn - cut)}</div></div>
        {plans.map((p) => (
          <div key={p.t} className="card fc-flat"><div className="dim xs stencil">{p.name.toUpperCase()} PLAN</div><div className="huge num">{LAUNCH_FREE ? '$0 now' : '$' + p.price}</div><div className="dim sm">{LAUNCH_FREE ? `then ${'$' + p.price}/mo, any number of jobs` : 'per month, any number of jobs'}</div><div className="dim sm">You keep {money(earn - p.price)}</div></div>
        ))}
      </div>
      <p className="dim xs">Some bidding apps keep around 20% of each job you win, so the slider starts there. Use your own number. Fees differ by company and change over time, so check any company's current terms. We never take a cut of your jobs; you and your customer settle the price directly.</p>
    </section>
  )
}

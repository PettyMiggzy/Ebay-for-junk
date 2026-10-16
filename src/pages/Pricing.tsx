import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FEATURES, TIERS, TIER_ORDER, tierRank } from '../lib/data'
import type { Tier } from '../lib/types'
import { useApp } from '../lib/store'
import { LaunchNote, Modal, Stripe } from '../components/ui'
import { BILLING_OPEN, BILLING_PROVIDER, IS_NATIVE_APP, LAUNCH_FREE, subsStartLabel } from '../lib/launch'
import SquareCard from '../components/SquareCard'
import { market, REMOTE } from '../lib/api'
import { useSeo } from '../lib/seo'
import { FeeCompare } from '../components/FeeCompare'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'

export default function Pricing() {
  const { profile, setTier, toast } = useApp()
  const nav = useNavigate()
  useSeo('Plans and pricing', 'Flat monthly plans for haulers: Hauler $9.99, Pro $19.99, Crew $39.99. Dumpster rental companies get their own page for $99.99 a month. No cut of your jobs.')
  const [pick, setPick] = useState<Tier | null>(null)
  const [buy, setBuy] = useState<'hauler' | 'pro' | 'crew' | null>(null)
  // practice mode: listed test accounts see the paid screens even while plans are closed for everyone else
  const open = BILLING_OPEN || !!profile?.billingTester
  const launchFree = LAUNCH_FREE && !profile?.billingTester
  const cur = profile?.tier ?? 'free'
  const go = (t: Tier) => {
    if (t === cur) return
    // connected mode and already paying with Stripe: changing plan happens in Stripe's customer page (Square plans are cancelled and re-bought from Account)
    if (REMOTE && profile?.subscription && BILLING_PROVIDER === 'stripe') return void market.portal().then((r) => { window.location.href = r.url }).catch((e) => toast((e as Error).message, 'warn'))
    if (t === 'free') { setTier('free'); toast('Switched to Lookie-Loo', 'info'); return }
    if (REMOTE) {
      // connected mode: real payments through Stripe, only once the owner has opened paid plans
      if (!open) return void toast(LAUNCH_FREE ? 'Paid plans open soon. Everything is free while we launch.' : 'Paid plans open soon.', 'info')
      if (profile?.guest) return void nav('/join')
      if (BILLING_PROVIDER === 'square' && (t === 'hauler' || t === 'pro' || t === 'crew')) return void setBuy(t)
      if (t === 'hauler' || t === 'pro' || t === 'crew') market.checkout(t).then((r) => { window.location.href = r.url }).catch((e) => toast((e as Error).message, 'warn'))
      return
    }
    setPick(t)
  }
  if (IS_NATIVE_APP) {
    // no prices, no buy buttons, no card form inside the phone apps (see launch.ts)
    return (
      <div>
        <h1 className="stencil title center">Plans</h1>
        <div className="card empty stack"><p><b>Plans can't be bought in this app.</b></p><p className="dim">{LAUNCH_FREE ? 'Everything is free while we launch.' : 'Your plan and its features show in your account.'}</p></div>
      </div>
    )
  }
  return (
    <div>
      <h1 className="stencil title center">Pick your plan</h1>
      <p className="center dim">Flat monthly price. We never take a cut of your jobs. Alerts are opt-in{launchFree ? ' (email is free during the launch)' : ''}.</p>
      <Stripe />
      <LaunchNote />
      <div className="tiers">
        {TIER_ORDER.map((t) => {
          const T = TIERS[t]
          return (
            <article key={t} className={`card tier ${t === 'pro' ? 'pop' : ''} ${t === cur ? 'cur' : ''}`}>
              {t === 'pro' && <span className="ribbon pop-r">MOST POPULAR</span>}
              <h3 className="stencil">{launchFree && t === 'free' ? 'Founding Hauler' : T.name}</h3>
              <div className="price num">{T.price === 0 ? 'FREE' : `$${T.price}`}{T.price > 0 && <span className="dim sm">/mo</span>}</div>
              <div className="dim sm">{launchFree && t === 'free' ? `Free while we launch. These perks end when paid plans start on ${subsStartLabel()}.` : T.blurb}</div>
              <ul className="feat">
                {FEATURES.map((f) => {
                  // while the launch is free, a free account bids like a Hauler and gets the launch features
                  const lf = launchFree && t === 'free'
                  const ok = tierRank(t) >= tierRank(f.min) || (lf && (tierRank('hauler') >= tierRank(f.min) || !!f.launch))
                  const detail = lf ? (f.label.startsWith('Cities') ? '5' : f.detail?.hauler) : f.detail?.[t]
                  return <li key={f.label} className={ok ? '' : 'no'}><Icon n={ok ? 'check' : 'x'} s={16} c={ok ? 'var(--g)' : '#666'} /> {f.label}{detail ? `: ${detail}` : ''}</li>
                })}
              </ul>
              <button className={`btn lg ${t === cur ? 'ghost' : ''}`} onClick={() => go(t)} disabled={t === cur || launchFree || (REMOTE && !open && t !== 'free')}>{launchFree ? (t === 'free' || t === 'hauler' ? 'Free during launch' : `Starts ${subsStartLabel().startsWith('a date') ? 'later' : subsStartLabel()}`) : t === cur ? 'Current plan' : t === 'free' ? 'Stay free' : REMOTE && !open ? 'Opens soon' : `Subscribe · $${T.price}/mo`}</button>
            </article>
          )
        })}
      </div>
      <FeeCompare />
      <section className="card tier pop-lite">
        <h2 className="stencil">Dumpster rental companies</h2>
        <div className="price num">{launchFree ? <>Free now<span className="dim sm"> · then $99.99/mo, or 10% off for our customers</span></> : <>$99.99<span className="dim sm">/mo, or 10% off for our customers</span></>}</div>
        <p className="dim">Your own page on Junk Junkies: service cities, dumpster sizes and prices, your website, and customer quote requests sent straight to you. Your phone number shows on your page if you give Junk Junkies customers 10% off. Once paid plans start, you can keep a page by offering that discount or by paying the $99.99/mo partner fee.</p>
        <ul className="feat"><li><Icon n="check" s={16} c="var(--g)" /> Your own company page</li><li><Icon n="check" s={16} c="var(--g)" /> Pick your service cities</li><li><Icon n="check" s={16} c="var(--g)" /> List sizes, prices and rental days</li><li><Icon n="check" s={16} c="var(--g)" /> Quote requests in your dashboard</li></ul>
        <div className="row gap wrap"><Link className="btn" to={profile?.guest ? '/join?mode=up&role=dumpster' : '/account'}>{profile?.guest ? 'Create a partner account' : 'Switch to a partner account'}</Link><Link className="btn ghost" to="/dumpsters">See dumpster rentals</Link></div>
      </section>
      <Modal open={!!buy} onClose={() => setBuy(null)} title={buy ? `${TIERS[buy].name} plan` : ''}>
        {buy && (
          <>
            <p className="big num">${TIERS[buy].price}<span className="dim sm">/mo</span></p>
            <p className="dim sm">Charged monthly to your card. Cancel any time and the plan runs to the end of the month you paid for. We never take a cut of your jobs.</p>
            <SquareCard amount={TIERS[buy].price} name={profile?.name ?? ''} email={profile?.email ?? ''} label={`Subscribe · $${TIERS[buy].price}/mo`}
              onToken={async (token) => { await market.subscribe(buy, token); setBuy(null); nav('/account?billing=ok') }} />
          </>
        )}
      </Modal>
      <Modal open={!!pick} onClose={() => setPick(null)} title={pick ? `${TIERS[pick].name} plan` : ''}>
        {pick && (
          <>
            <p className="big num">${TIERS[pick].price}<span className="dim sm">/mo</span></p>
            <p className="dim">Membership billing opens at launch. Until then you can preview this plan on this device to try every feature.</p>
            <div className="row gap"><button className="btn" onClick={() => { setTier(pick); setPick(null); toast(`You're on ${TIERS[pick].name}`, 'ok'); nav('/dashboard') }}>Preview {TIERS[pick].name}</button><button className="btn ghost" onClick={() => setPick(null)}>Not now</button></div>
          </>
        )}
      </Modal>
    </div>
  )
}

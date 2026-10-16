import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { listenForTaps, pushAvailable, refreshPush } from '../lib/push'
import { useApp } from '../lib/store'
import { ApiFail, REMOTE, auth } from '../lib/api'
import { CONTACT, DISCLAIMER, FACEBOOK, LEGAL_VERSION } from '../lib/legal'
import { METROS, metroSlug } from '../lib/data'
import { TierBadge, Stripe } from './ui'
import { IS_NATIVE_APP } from '../lib/launch'
import Icon from './Icon'
import ChatWidget from './ChatWidget'
import Ticker from './Ticker'
import ErrorBoundary from './ErrorBoundary'

const get = (k: string) => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const set = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, v)
  } catch {
    /* ignore */
  }
}

export function NoticeBar() {
  const [ok, setOk] = useState(() => get('jj_notice_ok') === '1')
  useEffect(() => { document.body.classList.toggle('has-notice', !ok); return () => document.body.classList.remove('has-notice') }, [ok])
  if (ok) return null
  return (
    <div className="notice" role="region" aria-label="Notice">
      <span>By using Junk Junkies you agree to our <Link to="/terms">Terms of Service</Link> and <Link to="/privacy">Privacy Policy</Link>.</span>
      <button className="btn" onClick={() => { set('jj_notice_ok', '1'); setOk(true) }}>OK</button>
    </div>
  )
}

function TermsGate() {
  const { profile, acceptTerms } = useApp()
  if (!profile || profile.guest || profile.terms?.v === LEGAL_VERSION) return null
  return (
    <div className="scrim">
      <div className="modal" role="dialog" aria-modal="true" aria-label="Terms">
        <h3 className="stencil">Terms and privacy</h3>
        <p>Please review and accept our <Link to="/terms" target="_blank">Terms of Service</Link> and <Link to="/privacy" target="_blank">Privacy Policy</Link> to keep using Junk Junkies.</p>
        <button className="btn lg" onClick={acceptTerms}>I agree</button>
      </div>
    </div>
  )
}

export function Toasts() {
  const { toasts } = useApp()
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>
      ))}
    </div>
  )
}

/** Connected mode: reminds people to click the link in their confirmation email, which they need before posting or bidding. */
function VerifyBanner() {
  const { profile, toast } = useApp()
  const [busy, setBusy] = useState(false)
  if (!REMOTE || !profile || profile.guest || profile.emailVerified !== false) return null
  const send = async () => {
    setBusy(true)
    try {
      await auth.resend()
      toast('Sent. Check your email.', 'ok')
    } catch (e) {
      toast(e instanceof ApiFail ? e.message : 'Something went wrong. Try again.', 'warn')
    } finally {
      setBusy(false)
    }
  }
  return <div className="pbar" role="status"><div className="wrap-in"><span>Confirm your email to post or bid. We sent you a link.</span> <button className="linkish" onClick={send} disabled={busy} style={{ minHeight: 44 }}>Send it again</button></div></div>
}

function PreviewBar() {
  const { profile, setRole, setTier } = useApp()
  const [off, setOff] = useState(() => get('jj_pbar_off') === '1')
  if (!profile || REMOTE) return null // real accounts have no preview switchers
  if (off) return <button className="pbar-show" onClick={() => { set('jj_pbar_off', null); setOff(false) }}>Preview</button>
  return (
    <div className="pbar" role="region" aria-label="Preview controls">
      <div className="wrap-in row gap wrap">
        <b className="stencil">Preview</b>
        <label>View as <select value={profile.role} onChange={(e) => setRole(e.target.value as never)}>
          <option value="hauler">Hauler</option><option value="customer">Customer</option><option value="commercial">Business</option><option value="dumpster">Dumpster partner</option>
        </select></label>
        {profile.role !== 'dumpster' && <label>Plan <select value={profile.tier} onChange={(e) => setTier(e.target.value as never)}>
          <option value="free">Lookie-Loo (free)</option><option value="hauler">Hauler</option><option value="pro">Pro</option><option value="crew">Crew</option>
        </select></label>}
        <button className="link" onClick={() => { set('jj_pbar_off', '1'); setOff(true) }}>Hide</button>
      </div>
    </div>
  )
}

export default function Layout() {
  const { profile, setRole, ready } = useApp()
  const loc = useLocation()
  // a block body on purpose: React treats anything an effect returns as its cleanup, and some browsers and extensions make scrollTo return a value
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [loc.pathname])
  useEffect(() => {
    if (/^\/(dashboard|account|post|my|job)(\/|$)/.test(loc.pathname)) {
      document.title = 'Junk Junkies'
      let m = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')
      if (!m) { m = document.createElement('meta'); m.name = 'robots'; document.head.appendChild(m) }
      m.content = 'noindex,nofollow'
    }
  }, [loc.pathname])
  const navigate = useNavigate()
  // phone app only: tapping a notification opens its page, and a phone that already said yes is kept fresh on the server
  const signedIn = !!profile && !profile.guest
  useEffect(() => {
    if (!pushAvailable()) return
    let stop: (() => void) | undefined
    let dead = false
    listenForTaps((path) => navigate(path)).then((s) => { if (dead) s(); else stop = s }).catch(() => undefined)
    return () => { dead = true; stop?.() }
  }, [navigate])
  useEffect(() => {
    if (signedIn) refreshPush().catch(() => undefined)
  }, [signedIn])
  const hauler = profile?.role === 'hauler'
  const dump = profile?.role === 'dumpster'
  const nav = [
    ...(dump ? [] : hauler ? [{ to: '/jobs', label: 'Browse', icon: 'home', end: false }] : [{ to: '/post', label: 'Post', icon: 'plus', end: false }]),
    { to: '/dashboard', label: hauler ? 'Dashboard' : dump ? 'My Page' : 'My Jobs', icon: hauler ? 'dash' : 'gavel', end: false },
    { to: '/haulers', label: 'Haulers', icon: 'truck', end: false },
    { to: '/dumpsters', label: 'Dumpsters', icon: 'tag', end: false },
    ...(IS_NATIVE_APP ? [] : [{ to: '/pricing', label: 'Plans', icon: 'cal', end: false }]),
  ]
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <div className="wrap-in row between">
          <Link to="/" className="brand" aria-label="Junk Junkies home"><img src="/img/logo-sm.png" alt="Junk Junkies" /></Link>
          <nav className="dnav" aria-label="Main">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'on' : '')}>{n.label}</NavLink>
            ))}
          </nav>
          {profile ? (
            <div className="row gap">
              {dump ? <span className="badge b-pro">DUMPSTER PARTNER</span> : <div className="seg" role="group" aria-label="Mode">
                <button className={profile.role === 'hauler' ? 'on' : ''} onClick={() => setRole('hauler')}>Hauling</button>
                <button className={profile.role === 'customer' ? 'on' : ''} onClick={() => setRole('customer')}>Posting</button>
                <button className={profile.role === 'commercial' ? 'on' : ''} onClick={() => setRole('commercial')}>Business</button>
              </div>}
              <span className="hide-s">{!dump && <TierBadge tier={profile.tier} />}</span>
              {!profile.guest && <NavLink to="/account" className="icon-btn acct-btn" aria-label="Account"><Icon n="user" s={18} /></NavLink>}   {/* a visitor who is not signed in has no account yet: the room goes to the mode switch and the Sign in button */}
            </div>
          ) : null}
          {profile?.guest && <Link to="/join" className="btn sm-btn">{REMOTE ? 'Sign in' : 'Join'}</Link>}
        </div>
        <Stripe />
      </header>
      <Ticker />
      <VerifyBanner />
      <PreviewBar />
      <main id="main" className="wrap-in page"><ErrorBoundary resetKey={loc.pathname}><Suspense fallback={<div className="dim center">Loading…</div>}>{ready ? <Outlet /> : <div className="dim center">Loading…</div>}</Suspense></ErrorBoundary></main>
      <footer className="foot wrap-in">
        <Stripe />
        <p className="dim sm">Junk Junkies · Junk pickup auctions across the USA &amp; Canada</p>
        <p className="dim xs">{DISCLAIMER}</p>
        <nav className="dim sm flinks" aria-label="Junk removal by city">
          {METROS.map((m) => <Link key={m.id} to={`/junk-removal/${metroSlug(m)}`}>{m.city}</Link>)}
        </nav>
        <p className="dim sm">
          <Link to="/terms">Terms of Service</Link> · <Link to="/privacy">Privacy Policy</Link> · <Link to="/dumpsters">Dumpster rentals</Link> · <Link to="/for-haulers">For haulers</Link> · <Link to="/get-bids">Get bids</Link> · <a href={FACEBOOK} target="_blank" rel="noopener noreferrer">Facebook</a> · <a href={`mailto:${CONTACT.email}`}>Contact us</a>
        </p>
        <p className="dim xs">City list from <a href="https://www.geonames.org/" rel="noopener noreferrer" target="_blank">GeoNames</a> (CC BY 4.0).</p>
      </footer>
      <nav className="tabbar" aria-label="Main mobile">
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'on' : '')}>
            <Icon n={n.icon} s={22} />
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
      <ChatWidget />
      <NoticeBar />
      <TermsGate />
      <Toasts />
    </>
  )
}

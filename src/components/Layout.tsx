import { Suspense, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useApp } from '../lib/store'
import { DISCLAIMER, LEGAL_VERSION } from '../lib/legal'
import { METROS, metroSlug } from '../lib/data'
import { TierBadge, Stripe } from './ui'
import Icon from './Icon'
import ChatWidget from './ChatWidget'

const OFF = 'jj_splash_off'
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

export function Splash() {
  const [show, setShow] = useState(() => get(OFF) !== '1')
  const [muted, setMuted] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [never, setNever] = useState(false)
  const ref = useRef<HTMLVideoElement>(null)
  const portrait = useRef(typeof window !== 'undefined' && window.matchMedia('(orientation: portrait)').matches).current
  const neverRef = useRef(false)
  neverRef.current = never

  const done = () => {
    if (neverRef.current) set(OFF, '1')
    setShow(false)
  }

  useEffect(() => {
    if (!show) return
    const v = ref.current
    if (!v) return
    // try with sound first; browsers may block it until the visitor interacts
    v.muted = false
    v.play().catch(() => {
      v.muted = true
      setMuted(true)
      setBlocked(true)
      v.play().catch(() => setShow(false))
    })
    const cap = setTimeout(() => setShow(false), 20000)
    return () => clearTimeout(cap)
  }, [show])

  const toggle = () => {
    const v = ref.current
    if (!v) return
    v.muted = !v.muted
    setMuted(v.muted)
    if (!v.muted) setBlocked(false)
    if (v.paused) v.play().catch(() => undefined)
  }

  if (!show) return null
  return (
    <div className="splash" role="dialog" aria-label="Junk Junkies intro">
      <video ref={ref} autoPlay playsInline preload="auto" poster={portrait ? '/img/splash-portrait.jpg' : '/img/hero.jpg'} onEnded={done} onClick={() => muted && toggle()}>
        <source src={portrait ? '/video/splash-portrait.mp4' : '/video/splash.mp4'} type="video/mp4" />
        <source src={portrait ? '/video/splash-portrait.webm' : '/video/splash.webm'} type="video/webm" />
      </video>
      <button className="sbtn left" onClick={toggle} aria-pressed={!muted}>{muted ? 'Unmute' : 'Mute'}</button>
      <button className="sbtn right" onClick={done}>Skip</button>
      {blocked && muted && <button className="sbtn mid" onClick={toggle}>Tap for sound</button>}
      <label className="never"><input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} /> Don't show this again</label>
    </div>
  )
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

function PreviewBar() {
  const { profile, setRole, setTier } = useApp()
  const [off, setOff] = useState(() => get('jj_pbar_off') === '1')
  if (!profile) return null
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
  const { profile, setRole } = useApp()
  const loc = useLocation()
  useEffect(() => window.scrollTo(0, 0), [loc.pathname])
  useEffect(() => {
    if (/^\/(dashboard|account|post|my|job)(\/|$)/.test(loc.pathname)) {
      document.title = 'Junk Junkies'
      let m = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')
      if (!m) { m = document.createElement('meta'); m.name = 'robots'; document.head.appendChild(m) }
      m.content = 'noindex,nofollow'
    }
  }, [loc.pathname])
  const hauler = profile?.role === 'hauler'
  const dump = profile?.role === 'dumpster'
  const nav = [
    ...(dump ? [] : hauler ? [{ to: '/jobs', label: 'Browse', icon: 'home', end: false }] : [{ to: '/post', label: 'Post', icon: 'plus', end: false }]),
    { to: '/dashboard', label: hauler ? 'Dashboard' : dump ? 'My Page' : 'My Jobs', icon: hauler ? 'dash' : 'gavel', end: false },
    { to: '/haulers', label: 'Haulers', icon: 'truck', end: false },
    { to: '/dumpsters', label: 'Dumpsters', icon: 'tag', end: false },
    { to: '/pricing', label: 'Plans', icon: 'cal', end: false },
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
              <NavLink to="/account" className="icon-btn acct-btn" aria-label="Account"><Icon n="user" s={18} /></NavLink>
            </div>
          ) : null}
          {profile?.guest && <Link to="/join" className="btn sm-btn">Join</Link>}
        </div>
        <Stripe />
      </header>
      <PreviewBar />
      <main id="main" className="wrap-in page"><Suspense fallback={<div className="dim center">Loading…</div>}><Outlet /></Suspense></main>
      <footer className="foot wrap-in">
        <Stripe />
        <p className="dim sm">Junk Junkies · Junk pickup auctions across the USA &amp; Canada</p>
        <p className="dim xs">{DISCLAIMER}</p>
        <nav className="dim sm flinks" aria-label="Junk removal by city">
          {METROS.map((m) => <Link key={m.id} to={`/junk-removal/${metroSlug(m)}`}>{m.city}</Link>)}
        </nav>
        <p className="dim sm">
          <Link to="/terms">Terms of Service</Link> · <Link to="/privacy">Privacy Policy</Link> · <Link to="/dumpsters">Dumpster rentals</Link> ·{' '}
          <button className="link" onClick={() => { set(OFF, null); location.reload() }}>Replay intro</button>
        </p>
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

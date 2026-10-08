import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useApp } from '../lib/store'
import { TierBadge, Stripe } from './ui'
import Icon from './Icon'

export function Splash() {
  const [show, setShow] = useState(() => {
    try {
      return !sessionStorage.getItem('jj_splash')
    } catch {
      return true
    }
  })
  const [muted, setMuted] = useState(true)
  const v = (el: HTMLVideoElement | null) => {
    if (el) el.muted = muted
  }
  const done = () => {
    try {
      sessionStorage.setItem('jj_splash', '1')
    } catch {
      /* ignore */
    }
    setShow(false)
  }
  useEffect(() => {
    if (!show) return
    const t = setTimeout(done, 14000)
    return () => clearTimeout(t)
  }, [show])
  if (!show) return null
  return (
    <div className="splash" role="dialog" aria-label="Junk Junkies intro">
      <video ref={v} src="/video/splash.mp4" autoPlay muted={muted} playsInline preload="auto" poster="/img/hero.jpg" onEnded={done} onError={done} />
      <button className="sbtn left" onClick={() => setMuted((m) => !m)}>{muted ? 'Sound on' : 'Sound off'}</button>
      <button className="sbtn right" onClick={done}>Enter</button>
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

export default function Layout() {
  const { profile, setRole } = useApp()
  const loc = useLocation()
  useEffect(() => window.scrollTo(0, 0), [loc.pathname])
  const hauler = profile?.role !== 'customer'
  const nav = [
    { to: '/', label: 'Browse', icon: 'home', end: true },
    ...(hauler ? [] : [{ to: '/post', label: 'Post', icon: 'plus' }]),
    { to: '/dashboard', label: hauler ? 'Dashboard' : 'My Jobs', icon: hauler ? 'dash' : 'gavel' },
    { to: '/pricing', label: 'Plans', icon: 'tag' },
    { to: '/account', label: 'Account', icon: 'user' },
  ]
  return (
    <>
      <header className="top">
        <div className="wrap-in row between">
          <Link to="/" className="brand" aria-label="Junk Junkies home"><img src="/img/logo-sm.png" alt="Junk Junkies" /></Link>
          <nav className="dnav" aria-label="Main">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'on' : '')}>{n.label}</NavLink>
            ))}
          </nav>
          {profile && (
            <div className="row gap">
              <div className="seg" role="group" aria-label="Mode">
                <button className={hauler ? 'on' : ''} onClick={() => setRole('hauler')}>Hauling</button>
                <button className={!hauler ? 'on' : ''} onClick={() => setRole('customer')}>Posting</button>
              </div>
              <span className="hide-s"><TierBadge tier={profile.tier} /></span>
            </div>
          )}
        </div>
        <Stripe />
      </header>
      <main className="wrap-in page"><Outlet /></main>
      <footer className="foot wrap-in">
        <Stripe />
        <p className="dim sm">Junk Junkies · Junk pickup auctions across the USA &amp; Canada · Demo mode: data lives on this device only.</p>
      </footer>
      <nav className="tabbar" aria-label="Main mobile">
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'on' : '')}>
            <Icon n={n.icon} s={22} />
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
      <Toasts />
    </>
  )
}

import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { INDUSTRIES, METROS } from '../lib/data'
import { useApp } from '../lib/store'
import type { Role } from '../lib/types'
import { Stripe } from '../components/ui'

export default function Welcome() {
  const { login } = useApp()
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role>('hauler')
  const [metro, setMetro] = useState('dal')
  const [email, setEmail] = useState('')
  const [agree, setAgree] = useState(false)
  const [company, setCompany] = useState('')
  const [industry, setIndustry] = useState(INDUSTRIES[0])
  return (
    <div className="welcome">
      <video className="logo-anim" autoPlay muted loop playsInline poster="/img/logo-anim-poster.jpg" aria-label="Junk Junkies">
        <source src="/video/logo-anim.mp4" type="video/mp4" />
        <source src="/video/logo-anim.webm" type="video/webm" />
      </video>
      <p className="center dim">Customers post junk. Haulers bid it down. Lowest bid wins.</p>
      <Stripe />
      <form className="card form" onSubmit={(e) => { e.preventDefault(); if (!agree) return; login(name, role, metro, email.trim(), role === 'commercial' ? { company: company.trim(), industry } : undefined); nav('/') }}>
        <h2 className="stencil">Get in the game</h2>
        <div className="three">
          <button type="button" className={`pick ${role === 'hauler' ? 'on' : ''}`} onClick={() => setRole('hauler')}><b className="stencil">I haul junk</b><span className="dim sm">Browse and bid on jobs</span></button>
          <button type="button" className={`pick ${role === 'customer' ? 'on' : ''}`} onClick={() => setRole('customer')}><b className="stencil">I have junk</b><span className="dim sm">Post it and get bids</span></button>
          <button type="button" className={`pick ${role === 'commercial' ? 'on' : ''}`} onClick={() => setRole('commercial')}><b className="stencil">I run a business</b><span className="dim sm">Builders, property managers, offices</span></button>
        </div>
        <label>Your name or company<input value={name} onChange={(e) => setName(e.target.value)} placeholder={role === 'hauler' ? 'e.g. Big Tex Hauling' : 'e.g. Jordan'}  maxLength={40} required /></label>
        {role === 'commercial' && (
          <>
            <label>Company name<input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="e.g. Ironline Builders" maxLength={60} required /></label>
            <label>Industry<select value={industry} onChange={(e) => setIndustry(e.target.value)}>{INDUSTRIES.map((i) => <option key={i}>{i}</option>)}</select></label>
          </>
        )}
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" maxLength={80} required /></label>
        <label>Your city
          <select value={metro} onChange={(e) => setMetro(e.target.value)}>
            <optgroup label="United States">{METROS.filter((m) => m.country === 'US').map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region}</option>)}</optgroup>
            <optgroup label="Canada">{METROS.filter((m) => m.country === 'CA').map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region}</option>)}</optgroup>
          </select>
        </label>
        <label className="agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required /> <span>I agree to the <Link to="/terms" target="_blank">Terms of Service</Link> and <Link to="/privacy" target="_blank">Privacy Policy</Link>.</span></label>
        <button className="btn lg" type="submit" disabled={!agree}>Let's go</button>
        <p className="dim xs">Alerts by email or text are optional and you choose them later in Account.</p>
      </form>
    </div>
  )
}

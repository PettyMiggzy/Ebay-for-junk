import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { METROS } from '../lib/data'
import { useApp } from '../lib/store'
import type { Role } from '../lib/types'
import { Stripe } from '../components/ui'

export default function Welcome() {
  const { login } = useApp()
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role>('hauler')
  const [metro, setMetro] = useState('dal')
  return (
    <div className="welcome">
      <video className="logo-anim" src="/video/logo-anim.mp4" autoPlay muted loop playsInline poster="/img/logo-anim-poster.jpg" aria-label="Junk Junkies" />
      <p className="center dim">Customers post junk. Haulers bid it down. Lowest bid wins.</p>
      <Stripe />
      <form className="card form" onSubmit={(e) => { e.preventDefault(); login(name, role, metro); nav('/') }}>
        <h2 className="stencil">Get in the game</h2>
        <div className="two">
          <button type="button" className={`pick ${role === 'hauler' ? 'on' : ''}`} onClick={() => setRole('hauler')}><b className="stencil">I haul junk</b><span className="dim sm">Browse and bid on jobs</span></button>
          <button type="button" className={`pick ${role === 'customer' ? 'on' : ''}`} onClick={() => setRole('customer')}><b className="stencil">I have junk</b><span className="dim sm">Post it and get bids</span></button>
        </div>
        <label>Your name or company<input value={name} onChange={(e) => setName(e.target.value)} placeholder={role === 'hauler' ? 'e.g. Big Tex Hauling' : 'e.g. Jordan'} maxLength={40} required /></label>
        <label>Your city
          <select value={metro} onChange={(e) => setMetro(e.target.value)}>
            <optgroup label="United States">{METROS.filter((m) => m.country === 'US').map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region}</option>)}</optgroup>
            <optgroup label="Canada">{METROS.filter((m) => m.country === 'CA').map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region}</option>)}</optgroup>
          </select>
        </label>
        <button className="btn lg" type="submit">Let's go</button>
        <p className="dim xs">Demo mode: no account is created. Your data stays on this device.</p>
      </form>
    </div>
  )
}

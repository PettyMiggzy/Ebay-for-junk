import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { METROS, TIERS, tierRank } from '../lib/data'
import { EMAIL_CONSENT, SMS_CONSENT, SMS_FINE_PRINT } from '../lib/legal'
import { useApp } from '../lib/store'
import { Locked, TierBadge } from '../components/ui'

const when = (ms?: number) => (ms ? new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '')
const goodEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)

export default function Account() {
  const { profile, updatePrefs, setMetro, logout, resetDemo, setTier, saveChannel, toast } = useApp()
  const nav = useNavigate()
  const p = profile!
  const rank = tierRank(p.tier)
  const canEmail = rank >= tierRank('pro')
  const canSms = rank >= tierRank('crew')
  const [email, setEmail] = useState(p.email)
  const [emailOn, setEmailOn] = useState(p.channels.email)
  const [phone, setPhone] = useState(p.phone)
  const [smsOn, setSmsOn] = useState(p.channels.sms)
  const [err, setErr] = useState({ email: '', sms: '' })
  const P = p.prefs
  const anyOn = p.channels.email || p.channels.sms

  const saveEmail = () => {
    if (emailOn && !goodEmail(email)) return setErr((e) => ({ ...e, email: 'Enter a valid email address.' }))
    setErr((e) => ({ ...e, email: '' }))
    saveChannel('email', emailOn, email.trim())
    toast(emailOn ? 'Email alerts on' : 'Email alerts off', 'ok')
  }
  const saveSms = () => {
    if (smsOn && phone.replace(/\D/g, '').length < 10) return setErr((e) => ({ ...e, sms: 'Enter a 10-digit mobile number.' }))
    setErr((e) => ({ ...e, sms: '' }))
    saveChannel('sms', smsOn, phone.trim())
    toast(smsOn ? 'Text alerts on' : 'Text alerts off', 'ok')
  }
  const cat = (k: keyof typeof P, label: string) => (
    <label className="sw"><span>{label}</span><input type="checkbox" checked={P[k]} onChange={(e) => updatePrefs({ [k]: e.target.checked })} /></label>
  )

  return (
    <div className="acct">
      <h1 className="stencil title">Account</h1>
      <div className="card form">
        <div className="row between"><b>{p.name}</b><TierBadge tier={p.tier} /></div>
        <label>Home city<select value={p.metroId} onChange={(e) => setMetro(e.target.value)}>{METROS.map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region} ({m.country})</option>)}</select></label>
        <div className="dim xs">Terms accepted {when(p.terms?.at)}</div>
      </div>

      <h3 className="stencil">Alerts: you pick the channel</h3>
      <p className="dim sm">Alerts are optional. Turn on only the channels you want, so you only get messages where you asked for them.</p>

      {!canEmail ? <Locked title="Email alerts" need="pro" note="Get new jobs in your inbox with Pro and above" /> : (
        <div className="card form">
          <b className="stencil">Email alerts</b>
          <label>Email address<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
          <div className="consent">
            <label className="agree"><input type="checkbox" checked={emailOn} onChange={(e) => setEmailOn(e.target.checked)} /> <span>{EMAIL_CONSENT} <Link to="/privacy">Privacy Policy</Link></span></label>
          </div>
          {err.email && <div className="err" role="alert">{err.email}</div>}
          {p.consent.email && <div className="dim xs">Opted in {when(p.consent.email.at)}</div>}
          <button className="btn" onClick={saveEmail}>Save email settings</button>
        </div>
      )}

      {!canSms ? <Locked title="Text alerts" need="crew" note={canEmail ? 'Crew can choose email, text or both' : 'Available on the Crew plan'} /> : (
        <div className="card form">
          <b className="stencil">Text alerts</b>
          <label>Mobile number<input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 123-4567" /></label>
          <div className="consent">
            <label className="agree"><input type="checkbox" checked={smsOn} onChange={(e) => setSmsOn(e.target.checked)} /> <span>{SMS_CONSENT} See our <Link to="/terms">Terms of Service</Link> and <Link to="/privacy">Privacy Policy</Link>.</span></label>
            <div className="dim xs">{SMS_FINE_PRINT}</div>
          </div>
          {err.sms && <div className="err" role="alert">{err.sms}</div>}
          {p.consent.sms && <div className="dim xs">Opted in {when(p.consent.sms.at)}</div>}
          <button className="btn" onClick={saveSms}>Save text settings</button>
          <p className="dim sm">Bid by text: reply <b>BID 120</b> to an alert to bid $120. Text and phone bidding go live when messaging is connected.</p>
        </div>
      )}

      {anyOn && (
        <div className="card form">
          <b className="stencil">What to alert me about</b>
          {cat('newListings', 'New jobs in my radius')}
          {cat('early', 'Early access jobs')}
          {cat('outbid', 'I got outbid')}
          {cat('wins', 'I won a job')}
        </div>
      )}

      <h3 className="stencil">Preview controls</h3>
      <div className="card form">
        <label>Switch plan to try features<select value={p.tier} onChange={(e) => setTier(e.target.value as never)}>{Object.entries(TIERS).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select></label>
        <div className="row gap wrap"><button className="btn ghost" onClick={() => { resetDemo(); toast('Listings reset', 'info') }}>Reset listings</button><button className="btn ghost" onClick={() => { logout(); nav('/') }}>Sign out</button></div>
      </div>
    </div>
  )
}

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { METROS, TIERS, tierRank } from '../lib/data'
import { useApp } from '../lib/store'
import { Locked, TierBadge } from '../components/ui'

export default function Account() {
  const { profile, updatePrefs, setMetro, logout, resetDemo, setTier, toast } = useApp()
  const nav = useNavigate()
  const [phone, setPhone] = useState(profile!.phone)
  const pro = tierRank(profile!.tier) >= tierRank('pro')
  const P = profile!.prefs
  const row = (k: keyof typeof P, label: string) => (
    <label className="sw"><span>{label}</span><input type="checkbox" checked={P[k]} disabled={!pro} onChange={(e) => updatePrefs({ [k]: e.target.checked })} /></label>
  )
  return (
    <div className="acct">
      <h1 className="stencil title">Account</h1>
      <div className="card form">
        <div className="row between"><b>{profile!.name}</b><TierBadge tier={profile!.tier} /></div>
        <label>Home city<select value={profile!.metroId} onChange={(e) => setMetro(e.target.value)}>{METROS.map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region} ({m.country})</option>)}</select></label>
      </div>
      <h3 className="stencil">Text alerts</h3>
      {!pro && <Locked title="Instant text alerts" need="pro" note="Get a text the second a job posts, and bid by replying" />}
      <div className={`card form ${pro ? '' : 'dimmed'}`}>
        <label>Mobile number<input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 123-4567" disabled={!pro} /></label>
        {row('newListings', 'New jobs in my radius')}
        {row('early', 'Early access jobs')}
        {row('outbid', 'I got outbid')}
        {row('wins', 'I won a job')}
        <button className="btn" disabled={!pro} onClick={() => { updatePrefs({}, phone); toast('Alert settings saved', 'ok') }}>Save</button>
        <p className="dim sm">Bid by text: reply <b>BID 120</b> to an alert to bid $120. Bid by phone: call the hotline, enter the job code, then your amount. Text and phone bidding switch on when messaging is connected.</p>
      </div>
      <h3 className="stencil">Demo controls</h3>
      <div className="card form">
        <label>Switch plan to test features<select value={profile!.tier} onChange={(e) => setTier(e.target.value as never)}>{Object.entries(TIERS).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select></label>
        <div className="row gap wrap"><button className="btn ghost" onClick={() => { resetDemo(); toast('Demo data reset', 'info') }}>Reset demo listings</button><button className="btn ghost" onClick={() => { logout(); nav('/') }}>Sign out</button></div>
      </div>
    </div>
  )
}

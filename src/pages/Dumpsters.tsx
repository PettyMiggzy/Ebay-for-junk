import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { DEMO } from '../lib/demo'
import { DUMPSTERS, DUMPSTER_YARDS, METROS, metroById } from '../lib/data'
import { DUMPSTER_DISCLAIMER } from '../lib/legal'
import { useApp } from '../lib/store'
import type { DumpsterPage } from '../lib/types'
import { useSeo } from '../lib/seo'
import { money } from '../lib/util'
import { Stripe } from '../components/ui'
import Icon from '../components/Icon'

export function allDumpsters(mine?: DumpsterPage): DumpsterPage[] {
  return [...(DEMO ? DUMPSTERS : []), ...(mine && mine.published ? [mine] : [])]
}

function Card({ d }: { d: DumpsterPage }) {
  const from = Math.min(...d.sizes.map((s) => s.price))
  return (
    <article className="card hcard">
      <div className="row between wrap">
        <Link to={`/dumpsters/${d.id}`}><h3 className="ltitle">{d.company}</h3></Link>
        <span className="chip good sm">from {money(from)}</span>
      </div>
      <p className="dim sm clamp">{d.tagline || d.about}</p>
      <div className="row wrap gap">{d.metros.map((m) => <span key={m} className="pill"><Icon n="pin" s={13} /> {metroById(m).city}, {metroById(m).region}</span>)}</div>
      <div className="row wrap gap">{d.sizes.map((s) => <span key={s.yd} className="chip sm">{s.yd} yd</span>)}</div>
      <Link className="btn" to={`/dumpsters/${d.id}`}>View and get a quote</Link>
    </article>
  )
}

export default function Dumpsters() {
  const { profile } = useApp()
  useSeo('Dumpster rental near you', 'Compare roll-off dumpster rental companies by city and size across the USA and Canada. Request a quote in minutes.')
  const all = allDumpsters(profile?.dumpster)
  const [metro, setMetro] = useState('')
  const [yd, setYd] = useState('')
  const metros = useMemo(() => METROS.filter((m) => all.some((d) => d.metros.includes(m.id))), [all])
  const list = all.filter((d) => (!metro || d.metros.includes(metro)) && (!yd || d.sizes.some((s) => s.yd === Number(yd))))
  return (
    <div>
      <h1 className="stencil title">Dumpster rentals</h1>
      <p className="dim">Find a roll-off dumpster company near you, compare sizes and prices, and request a quote. Rental companies get their own page on Junk Junkies.</p>
      <div className="row gap wrap"><Link className="btn" to={profile?.guest ? '/join' : '/account'}>List your dumpster company · $99.99/mo</Link><Link className="btn ghost" to="/pricing">See pricing</Link></div>
      <Stripe />
      <div className="filters four">
        <label className="fl">City<select value={metro} onChange={(e) => setMetro(e.target.value)}><option value="">All cities</option>{metros.map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region}</option>)}</select></label>
        <label className="fl">Size<select value={yd} onChange={(e) => setYd(e.target.value)}><option value="">Any size</option>{DUMPSTER_YARDS.map((y) => <option key={y} value={y}>{y} yard</option>)}</select></label>
      </div>
      {list.length === 0 ? <div className="card empty"><h3 className="stencil">No companies listed here yet</h3><p className="dim">Run a dumpster company? Be the first in this city.</p></div> : <div className="grid">{list.map((d) => <Card key={d.id} d={d} />)}</div>}
      <p className="dim xs">{DUMPSTER_DISCLAIMER}</p>
    </div>
  )
}

export function DumpsterProfile() {
  const { id } = useParams()
  const { profile, submitLead } = useApp()
  const d = allDumpsters(profile?.dumpster).find((x) => x.id === id) ?? (id === 'me' ? profile?.dumpster : undefined)
  useSeo(d ? `${d.company} dumpster rental` : 'Dumpster rental', d ? `${d.company}: ${d.tagline || 'roll-off dumpster rental'}. See sizes, prices and service areas, and request a quote.` : 'Dumpster rental')
  const [f, setF] = useState({ name: '', phone: '', email: '', metroId: d?.metros[0] ?? 'dal', size: d?.sizes[0]?.yd ?? 20, start: '', message: '' })
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState('')
  if (!d) return <div className="card empty"><h3 className="stencil">Company not found</h3><Link className="btn" to="/dumpsters">All dumpster rentals</Link></div>
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    if (f.name.trim().length < 2 || f.phone.replace(/\D/g, '').length < 10) return setErr('Add your name and a 10-digit phone number.')
    setErr('')
    submitLead({ dumpsterId: d.id, name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim(), metroId: f.metroId, size: Number(f.size), start: f.start, message: f.message.trim() })
    setSent(true)
  }
  return (
    <div>
      <Link className="link" to="/dumpsters"><Icon n="back" s={16} /> All dumpster rentals</Link>
      <div className="d-grid">
        <section className="card hprofile">
          <h1 className="stencil title">{d.company}</h1>
          {d.tagline && <div className="dim">{d.tagline}</div>}
          <p>{d.about || 'This company has not added a description yet.'}</p>
          <div><div className="dim xs stencil">SERVES</div><div className="row wrap gap">{d.metros.map((m) => <span key={m} className="pill">{metroById(m).city}, {metroById(m).region}</span>)}</div></div>
          <div>
            <div className="dim xs stencil">SIZES AND PRICES</div>
            <table className="ptable"><thead><tr><th>Size</th><th>Price</th><th>Days</th><th>Tons incl.</th></tr></thead>
              <tbody>{d.sizes.map((s) => <tr key={s.yd}><td><b>{s.yd} yard</b></td><td className="num">{money(s.price)}</td><td>{s.days}</td><td>{s.tons}</td></tr>)}</tbody></table>
            <p className="dim sm">Delivery: {d.delivery ? money(d.delivery) : 'included'} · Extra day: {money(d.extraDay)}. Prices are set by the company and may change. Confirm the final price, weight limits and any permit needs with the company.</p>
          </div>
          <div className="row wrap gap">{d.phone && <a className="chip good" href={`tel:${d.phone.replace(/[^\d+]/g, '')}`}>{d.phone}</a>}{d.website && <span className="chip">{d.website}</span>}</div>
          <p className="dim xs">{DUMPSTER_DISCLAIMER}</p>
        </section>
        <aside className="card panel">
          <h3 className="stencil">Request a quote</h3>
          {sent ? <div className="status ok">Request sent to {d.company}. They will contact you directly.</div> : (
            <form className="form" onSubmit={send} noValidate>
              <label>Your name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={60} /></label>
              <label>Phone<input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="(555) 123-4567" /></label>
              <label>Email (optional)<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
              <div className="two">
                <label>City<select value={f.metroId} onChange={(e) => setF({ ...f, metroId: e.target.value })}>{d.metros.map((m) => <option key={m} value={m}>{metroById(m).city}</option>)}</select></label>
                <label>Size<select value={f.size} onChange={(e) => setF({ ...f, size: Number(e.target.value) })}>{d.sizes.map((s) => <option key={s.yd} value={s.yd}>{s.yd} yard</option>)}</select></label>
              </div>
              <label>Needed by<input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
              <label>What are you tossing?<textarea rows={3} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} maxLength={400} /></label>
              {err && <div className="err" role="alert">{err}</div>}
              <button className="btn lg" type="submit">Send request</button>
              <p className="dim xs">Your details go to this company so they can contact you. See our <Link to="/privacy">Privacy Policy</Link>.</p>
            </form>
          )}
        </aside>
      </div>
    </div>
  )
}

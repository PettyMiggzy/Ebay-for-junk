import SafetyActions from '../components/SafetyActions'
import { IS_NATIVE_APP, LAUNCH_FREE } from '../lib/launch'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { DEMO } from '../lib/demo'
import { DUMPSTERS, DUMPSTER_YARDS, METROS, metroById } from '../lib/data'
import { DUMPSTER_DISCLAIMER } from '../lib/legal'
import { useApp } from '../lib/store'
import { market, REMOTE } from '../lib/api'
import { dumpFromServer } from '../lib/dumpMap'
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
      {d.photo && <Link to={`/dumpsters/${d.id}`}><img className="dimg" src={d.photo} alt={`${d.company} dumpsters`} loading="lazy" /></Link>}
      <div className="row between wrap">
        <Link to={`/dumpsters/${d.id}`}><h3 className="ltitle">{d.company}</h3></Link>
        <span className="chip good sm">from {money(from)}</span>
      </div>
      <p className="dim sm clamp">{d.tagline || d.about}</p>
      {(d.discountPct ?? 0) >= 10 && <span className="chip good sm">{d.discountPct}% off for Junk Junkies customers</span>}
      <div className="row wrap gap">{d.metros.map((m) => <span key={m} className="pill"><Icon n="pin" s={13} /> {metroById(m).city}, {metroById(m).region}</span>)}</div>
      <div className="row wrap gap">{d.sizes.map((s) => <span key={s.yd} className="chip sm">{s.yd} yd</span>)}</div>
      <Link className="btn" to={`/dumpsters/${d.id}`}>View and get a quote</Link>
    </article>
  )
}

/** Connected mode: the real companies from the server. The demo keeps its sample companies. */
function useServerDumpsters(): DumpsterPage[] | null {
  const [list, setList] = useState<DumpsterPage[] | null>(REMOTE ? null : [])
  useEffect(() => {
    if (!REMOTE) return
    let live = true
    market.dumpsters().then((r) => { if (live) setList(r.companies.map(dumpFromServer)) }).catch(() => { if (live) setList([]) })
    return () => { live = false }
  }, [])
  return list
}

export default function Dumpsters() {
  const { profile } = useApp()
  const server = useServerDumpsters()
  useSeo('Dumpster rental near you', 'Compare roll-off dumpster rental companies by city and size across the USA and Canada. Request a quote in minutes.')
  const all = REMOTE ? server ?? [] : allDumpsters(profile?.dumpster)
  const [metro, setMetro] = useState('')
  const [yd, setYd] = useState('')
  const metros = useMemo(() => METROS.filter((m) => all.some((d) => d.metros.includes(m.id))), [all])
  const list = all.filter((d) => (!metro || d.metros.includes(metro)) && (!yd || d.sizes.some((s) => s.yd === Number(yd))))
  return (
    <div>
      <h1 className="stencil title">Dumpster rentals</h1>
      <p className="dim">Find a roll-off dumpster company near you, compare sizes and prices, and request a quote. Rental companies get their own page on Junk Junkies. {LAUNCH_FREE ? 'It is free while we launch, and companies' : 'Companies'} that give Junk Junkies customers a discount (10% or more) show their phone number and a green badge.</p>
      <div className="row gap wrap"><Link className="btn" to={profile?.guest ? '/join?mode=up&role=dumpster' : '/account'}>List your dumpster company{LAUNCH_FREE ? ' · free' : ''}</Link>{!IS_NATIVE_APP && <Link className="btn ghost" to="/pricing">See pricing</Link>}</div>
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

/** Finds the company: the demo list, or in connected mode the server (a company's own draft too, so it can preview its page). */
export function DumpsterProfile() {
  const { id } = useParams()
  const { profile } = useApp()
  const [remote, setRemote] = useState<DumpsterPage | null | undefined>(REMOTE ? undefined : null)
  useEffect(() => {
    if (!REMOTE || !id) return
    let live = true
    setRemote(undefined)
    market.dumpster(id).then((r) => r.company).catch(() => null).then(async (c) => {
      if (c) return dumpFromServer(c)
      if (profile && !profile.guest && profile.id === id) { const mine = await market.myDumpster().catch(() => null); if (mine?.company) return dumpFromServer(mine.company) }
      return null
    }).then((d) => { if (live) setRemote(d) })
    return () => { live = false }
  }, [id, profile?.id])
  const d = REMOTE ? remote : allDumpsters(profile?.dumpster).find((x) => x.id === id) ?? (id === 'me' ? profile?.dumpster : undefined)
  useSeo(d ? `${d.company} dumpster rental` : 'Dumpster rental', d ? `${d.company}: ${d.tagline || 'roll-off dumpster rental'}. See sizes, prices and service areas, and request a quote.` : 'Dumpster rental')
  if (REMOTE && remote === undefined) return <div className="card empty"><p className="dim">Loading…</p></div>
  if (!d) return <div className="card empty"><h3 className="stencil">Company not found</h3><Link className="btn" to="/dumpsters">All dumpster rentals</Link></div>
  // keyed on the company so the form always starts with that company's first city and size
  return <DumpsterView key={d.id} d={d} />
}

function DumpsterView({ d }: { d: DumpsterPage }) {
  const { profile, submitLead, toast } = useApp()
  const [f, setF] = useState({ name: '', phone: '', email: '', metroId: d.metros[0] ?? 'dal', size: d.sizes[0]?.yd ?? 20, start: '', message: '' })
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState('')
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    const hasPhone = f.phone.replace(/\D/g, '').length >= 10
    if (f.name.trim().length < 2) return setErr('Add your name.')
    if (f.phone.trim() && !hasPhone) return setErr('Enter a full phone number, or leave it blank and use email.')
    if (!hasPhone && !(REMOTE ? f.email.trim() || profile?.email : f.email.trim())) return setErr('Add a phone number or an email so the company can reach you.')
    setErr('')
    if (REMOTE) {
      if (profile?.guest) return setErr('Sign in or create a free account to request a quote.')
      market.dumpsterLead(d.id, { name: f.name.trim(), phone: f.phone.trim(), email: (f.email.trim() || profile?.email) ?? '', metro_id: f.metroId, yards: Number(f.size), needed_by: f.start || null, message: f.message.trim() })
        .then(() => setSent(true))
        .catch((ex) => { setErr((ex as Error).message); toast((ex as Error).message, 'warn') })
      return
    }
    submitLead({ dumpsterId: d.id, name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim(), metroId: f.metroId, size: Number(f.size), start: f.start, message: f.message.trim() })
    setSent(true)
  }
  return (
    <div>
      <Link className="link" to="/dumpsters"><Icon n="back" s={16} /> All dumpster rentals</Link>
      <div className="d-grid">
        <section className="card hprofile">
          {d.photo && <img className="dimg big" src={d.photo} alt={`${d.company} dumpsters`} />}
          {!!d.gallery?.length && <div className="wphotos">{d.gallery.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt={`${d.company} photo`} loading="lazy" width="140" height="140" /></a>)}</div>}
          <h1 className="stencil title">{d.company}</h1>
          {profile && d.id !== profile.id && <SafetyActions report={{ kind: 'dumpster', id: d.id }} name={d.company} />}
          {d.tagline && <div className="dim">{d.tagline}</div>}
          <p>{d.about || 'This company has not added a description yet.'}</p>
          <div><div className="dim xs stencil">SERVES</div><div className="row wrap gap">{d.metros.map((m) => <span key={m} className="pill">{metroById(m).city}, {metroById(m).region}</span>)}</div></div>
          <div>
            <div className="dim xs stencil">SIZES AND PRICES</div>
            <table className="ptable"><thead><tr><th>Size</th><th>Price</th><th>Days</th><th>Tons incl.</th></tr></thead>
              <tbody>{d.sizes.map((s) => <tr key={s.yd}><td><b>{s.yd} yard</b></td><td className="num">{money(s.price)}</td><td>{s.days}</td><td>{s.tons}</td></tr>)}</tbody></table>
            <p className="dim sm">Delivery: {d.delivery ? money(d.delivery) : 'included'}{d.extraDay > 0 ? ` · Extra day: ${money(d.extraDay)}` : ''}. Prices are set by the company and may change. Confirm the final price, weight limits and any permit needs with the company.</p>
          </div>
          {(d.discountPct ?? 0) >= 10 && <div className="status ok"><b>{d.discountPct}% off for Junk Junkies customers.</b> {d.company} promises {d.discountPct}% off the prices on this page to people who find them here. When you call or send a request, say you saw them on Junk Junkies and ask for the discount. We cannot check it, so if they do not honor it, email us.</div>}
          <div className="row wrap gap">{d.phone && <a className="chip good" href={`tel:${d.phone.replace(/[^\d+]/g, '')}`}>{d.phone}</a>}{d.website && <a className="chip" href={/^https?:\/\//i.test(d.website) ? d.website : `https://${d.website}`} target="_blank" rel="noopener noreferrer nofollow">{d.website}</a>}</div>
          <p className="dim xs">{DUMPSTER_DISCLAIMER}</p>
        </section>
        <aside className="card panel">
          <h3 className="stencil">Request a quote</h3>
          {sent ? <div className="status ok">Request sent to {d.company}. They will contact you directly.</div> : (
            <form className="form" onSubmit={send} noValidate>
              <label>Your name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={60} /></label>
              <label>Phone (optional)<input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="(555) 123-4567" /></label>
              <label>Email{REMOTE ? ' (we use your account email if blank)' : ' (optional)'}<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
              <div className="two">
                <label>City<select value={f.metroId} onChange={(e) => setF({ ...f, metroId: e.target.value })}>{d.metros.map((m) => <option key={m} value={m}>{metroById(m).city}</option>)}</select></label>
                <label>Size<select value={f.size} onChange={(e) => setF({ ...f, size: Number(e.target.value) })}>{d.sizes.map((s) => <option key={s.yd} value={s.yd}>{s.yd} yard</option>)}</select></label>
              </div>
              <label>Needed by<input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
              <label>What are you tossing?<textarea rows={3} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} maxLength={400} /></label>
              {err && <div className="err" role="alert">{err}</div>}
              {REMOTE && profile?.guest && <p className="dim sm">You need a free account to send a request. <Link to="/join">Sign in or create one</Link>.</p>}
              <button className="btn lg" type="submit">Send request</button>
              <p className="dim xs">Your details go to this company so they can contact you. See our <Link to="/privacy">Privacy Policy</Link>.</p>
            </form>
          )}
        </aside>
      </div>
    </div>
  )
}

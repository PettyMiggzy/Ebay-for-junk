import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { REGIONS, SERVICES } from '../lib/data'
import { buildDirectory, initials } from '../lib/directory'
import { useApp } from '../lib/store'
import type { HaulerPublic } from '../lib/types'
import { Stars, Stripe, TierBadge, TopRatedBadge, VerifiedBadge } from '../components/ui'
import { useSeo } from '../lib/seo'
import { DISCLAIMER } from '../lib/legal'
import Icon from '../components/Icon'
import SafetyActions from '../components/SafetyActions'

function SaveBtn({ id }: { id: string }) {
  const { profile, toggleSaved } = useApp()
  if (!profile || id === profile.id) return null
  const on = profile.saved.includes(id)
  return <button className={`chip ${on ? 'on' : ''}`} onClick={() => toggleSaved(id)} aria-pressed={on}>{on ? 'Saved' : 'Save'}</button>
}

export function HaulerCard({ h }: { h: HaulerPublic }) {
  const featured = h.tier === 'crew'
  return (
    <article className={`card hcard ${featured ? 'feat-card' : ''}`}>
      {featured && <span className="ribbon pop-r"><Icon n="trophy" s={13} /> FEATURED</span>}
      <div className="row gap">
        <div className="big-av">{initials(h.name)}</div>
        <div className="grow">
          <Link to={`/hauler/${h.id}`}><h3 className="ltitle">{h.name}</h3></Link>
          <div className="dim sm"><Stars v={h.rating} n={h.reviews} />{h.jobs > 0 && ` · ${h.jobs} job${h.jobs === 1 ? '' : 's'}`}</div>
        </div>
        <div className="col end gap"><TierBadge tier={h.tier} />{h.topRated && <TopRatedBadge />}{h.verified && <VerifiedBadge />}</div>
      </div>
      {!!h.photos?.length && <div className="wphotos sm-ph">{h.photos.slice(0, 3).map((u) => <img key={u} src={u} alt="" loading="lazy" width="96" height="96" />)}</div>}
      <p className="dim sm clamp">{h.bio}</p>
      <div className="row wrap gap">{h.states.map((s) => <span key={s} className="pill">{REGIONS[s] ?? s}</span>)}</div>
      <div className="row wrap gap">{h.services.slice(0, 3).map((s) => <span key={s} className="chip good sm">{s}</span>)}{h.services.length > 3 && <span className="dim sm">+{h.services.length - 3}</span>}</div>
      <div className="row between wrap">
        <span className="dim xs">{h.insured ? 'Insured' : 'Insurance not listed'} · {h.licensed ? 'Licensed' : 'License not listed'}</span>
        <div className="row gap"><SaveBtn id={h.id} /><Link className="btn" to={`/hauler/${h.id}`}>View profile</Link></div>
      </div>
    </article>
  )
}

export default function Haulers() {
  const { profile, state, now } = useApp()
  useSeo('Recommended haulers by state', 'Find junk removal, post-construction cleanup and debris haulers by state or province across the USA and Canada. Featured Crew haulers at the top.')
  const all = useMemo(() => buildDirectory(profile, state.listings, now), [profile, state.listings, now])
  const [region, setRegion] = useState('')
  const [service, setService] = useState('')
  const [minR, setMinR] = useState('0')
  const [ins, setIns] = useState(false)
  const regions = [...new Set(all.flatMap((h) => h.states))].sort()
  const list = all
    .filter((h) => (!region || h.states.includes(region)) && (!service || h.services.includes(service)) && h.rating >= Number(minR) && (!ins || h.insured))
    .sort((a, b) => b.rating - a.rating)
  const featured = list.filter((h) => h.tier === 'crew')
  const rest = list.filter((h) => h.tier !== 'crew')
  return (
    <div>
      <h1 className="stencil title">Recommended haulers</h1>
      <p className="dim">Find crews for post-construction cleanup, debris removal, move-outs and commercial work. Crew haulers are featured at the top.</p>
      <Stripe />
      <div className="filters four">
        <label className="fl">State or province<select value={region} onChange={(e) => setRegion(e.target.value)}><option value="">All</option>{regions.map((r) => <option key={r} value={r}>{REGIONS[r] ?? r}</option>)}</select></label>
        <label className="fl">Service<select value={service} onChange={(e) => setService(e.target.value)}><option value="">Any</option>{SERVICES.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="fl">Min rating<select value={minR} onChange={(e) => setMinR(e.target.value)}><option value="0">Any</option><option value="4.5">4.5+</option><option value="4.7">4.7+</option><option value="4.9">4.9+</option></select></label>
        <label className="agree fl-check"><input type="checkbox" checked={ins} onChange={(e) => setIns(e.target.checked)} /> Insured only</label>
      </div>
      {featured.length > 0 && (
        <section>
          <h3 className="stencil">Featured</h3>
          <div className="grid">{featured.map((h) => <HaulerCard key={h.id} h={h} />)}</div>
        </section>
      )}
      {rest.length > 0 && (
        <section>
          <h3 className="stencil">All haulers</h3>
          <div className="grid">{rest.map((h) => <HaulerCard key={h.id} h={h} />)}</div>
        </section>
      )}
      {list.length === 0 && <div className="card empty"><h3 className="stencil">No haulers match</h3><p className="dim">Try another state or service.</p></div>}
      <p className="dim xs">{DISCLAIMER}</p>
    </div>
  )
}

export function HaulerProfile() {
  const { id } = useParams()
  const { profile, state, now } = useApp()
  const h = buildDirectory(profile, state.listings, now).find((x) => x.id === id)
  if (!h) return <div className="card empty"><h3 className="stencil">No public profile yet</h3><p className="dim">This hauler has not set up a public profile.</p><Link className="btn" to="/haulers">All haulers</Link></div>
  return (
    <div>
      <Link className="link" to="/haulers"><Icon n="back" s={16} /> All haulers</Link>
      <div className="card hprofile">
        <div className="row gap wrap">
          <div className="big-av lg-av">{initials(h.name)}</div>
          <div className="grow">
            <h1 className="stencil title">{h.name} <TierBadge tier={h.tier} /></h1>
            <div className="dim"><Stars v={h.rating} n={h.reviews} />{h.jobs > 0 && ` · ${h.jobs} job${h.jobs === 1 ? '' : 's'}`}{h.years > 0 ? ` · ${h.years} yr${h.years === 1 ? "" : "s"} on the platform` : ""}</div>
          </div>
          <SaveBtn id={h.id} />
        </div>
        {h.tier === 'crew' && <div className="status ok"><Icon n="trophy" s={14} /> Featured hauler</div>}
        {h.topRated && <div className="row wrap gap"><TopRatedBadge /></div>}
        {!!h.photos?.length && (
          <div><div className="dim xs stencil">RECENT WORK</div><div className="wphotos">{h.photos.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="Photo of this hauler's work" loading="lazy" width="140" height="140" /></a>)}</div></div>
        )}
        <p>{h.bio}</p>
        <Stripe />
        <div className="two-up">
          <div><div className="dim xs stencil">SERVES</div><div className="row wrap gap">{h.states.length ? h.states.map((s) => <span key={s} className="pill">{REGIONS[s] ?? s}</span>) : <span className="dim">Not listed yet</span>}</div></div>
          <div><div className="dim xs stencil">EQUIPMENT</div><div>{h.fleet}</div></div>
        </div>
        <div><div className="dim xs stencil">SERVICES</div><div className="row wrap gap">{h.services.length ? h.services.map((s) => <span key={s} className="chip good">{s}</span>) : <span className="dim">Not listed yet</span>}</div></div>
        <div className="row wrap gap">{h.verified && <VerifiedBadge long />}<span className={`chip ${h.insured ? 'good' : ''}`}>{h.insured ? (h.verified ? 'Insured' : 'Insured (self-reported)') : 'Insurance not listed'}</span><span className={`chip ${h.licensed ? 'good' : ''}`}>{h.licensed ? 'Licensed (self-reported)' : 'License not listed'}</span></div>
        {profile && h.id !== profile.id && <SafetyActions report={{ kind: 'hauler', id: h.id }} block={{ account_id: h.id }} name={h.name} />}
        <p className="dim xs">{DISCLAIMER}</p>
        {profile && profile.role !== 'hauler' && <Link className="btn lg" to="/post">Post a job for bids</Link>}
      </div>
    </div>
  )
}

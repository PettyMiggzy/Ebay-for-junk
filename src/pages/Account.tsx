import { useEffect, useState } from 'react'
import CityPicker from '../components/CityPicker'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {REGIONS, SERVICES, TIERS, effectiveTier, metroById, tierRank } from '../lib/data'
import { ApiFail, auth, market, REMOTE, uploadPhoto } from '../lib/api'
import { shrink } from '../lib/image'
import { BILLING_PROVIDER, IS_NATIVE_APP, LAUNCH_FREE, TEXT_ALERTS_LIVE } from '../lib/launch'
import { EMAIL_CONSENT, SMS_CONSENT, SMS_FINE_PRINT } from '../lib/legal'
import { useApp } from '../lib/store'
import { Locked, Modal, TierBadge } from '../components/ui'
import SquareCard from '../components/SquareCard'
import { disablePush, enablePush, pushAvailable, pushStatus } from '../lib/push'

const when = (ms?: number) => (ms ? new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '')
const goodEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)

// The form copies the profile into local state once, so it restarts when the real account replaces the guest.
export default function Account() {
  const { profile } = useApp()
  return <AccountForm key={profile?.id} />
}

function AccountForm() {
  const { profile, refresh, maxRadius, saveAreas, updatePrefs, setMetro, setRole, logout, resetDemo, setTier, saveChannel, savePub, toast } = useApp()
  const nav = useNavigate()
  const [qs, setQs] = useSearchParams()
  const p = profile!
  // coming back from Stripe: the plan arrives by a message from Stripe a moment later, so say so and check a few times
  const paid = qs.get('billing') === 'ok'
  useEffect(() => {
    if (!paid) return
    toast('Payment received. Your plan is turning on, this takes a few seconds.', 'ok')
    let n = 0
    const t = setInterval(() => { n++; void refresh(); if (n >= 6) clearInterval(t) }, 3000)
    setQs({}, { replace: true })
    return () => { clearInterval(t) }
  }, [paid])
  const rank = tierRank(effectiveTier(p.tier))
  // customers, businesses and dumpster companies always get email about their own jobs and requests; haulers need a plan after the free launch
  const canEmail = rank >= tierRank('pro') || LAUNCH_FREE || p.role !== 'hauler'
  const canSms = rank >= tierRank('crew')
  const [email, setEmail] = useState(p.email)
  const [emailOn, setEmailOn] = useState(p.channels.email)
  const [phone, setPhone] = useState(p.phone)
  const [smsOn, setSmsOn] = useState(p.channels.sms)
  const [err, setErr] = useState({ email: '', sms: '' })
  const [pub, setPub] = useState(p.pub)
  const [areas, setAreas] = useState(p.areas ?? [])
  const [homePick, setHomePick] = useState(p.metroId)   // the chosen home city is only saved when the person taps Save (one change per 30 days)
  const [newCity, setNewCity] = useState('')
  const [push, setPush] = useState<'on' | 'off' | 'denied' | null>(null)
  useEffect(() => {
    if (!pushAvailable() || p.guest) return
    pushStatus().then(setPush).catch(() => setPush('off'))
  }, [])
  const [cardOpen, setCardOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const flip = (k: 'services' | 'states', v: string) => setPub((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }))
  const P = p.prefs
  const anyOn = p.channels.email || p.channels.sms

  const saveEmail = () => {
    if (emailOn && !goodEmail(email)) return setErr((e) => ({ ...e, email: 'Enter a valid email address.' }))
    setErr((e) => ({ ...e, email: '' }))
    saveChannel('email', emailOn, REMOTE ? p.email : email.trim())
    if (!REMOTE) toast(emailOn ? 'Email alerts on' : 'Email alerts off', 'ok')
  }
  const saveSms = () => {
    if (smsOn && phone.replace(/\D/g, '').length < 10) return setErr((e) => ({ ...e, sms: 'Enter a 10-digit mobile number.' }))
    setErr((e) => ({ ...e, sms: '' }))
    saveChannel('sms', smsOn, phone.trim())
    if (!REMOTE) toast(smsOn ? 'Text alerts on' : 'Text alerts off', 'ok')
  }
  const cat = (k: keyof typeof P, label: string) => (
    <label className="sw"><span>{label}</span><input type="checkbox" checked={P[k]} onChange={(e) => updatePrefs({ [k]: e.target.checked })} /></label>
  )

  return (
    <div className="acct">
      <h1 className="stencil title">Account</h1>
      {p.guest && <div className="card form"><b className="stencil">You are previewing as a guest</b><p className="dim sm">{REMOTE ? 'Browsing works without an account. Create a free one to post jobs, bid, and save your name, city and alert choices.' : 'Everything works without an account while we build. Create one to save your name, city and alert choices.'}</p><Link className="btn" to="/join">Create an account</Link></div>}
      <div className="card form">
        <div className="row between"><b>{p.name}</b>{p.role === 'hauler' && <TierBadge tier={p.tier} />}</div>
        {REMOTE && !p.guest && (p.subscription || p.tier !== 'free') && (BILLING_PROVIDER === 'stripe' && !IS_NATIVE_APP
          ? <button type="button" className="btn ghost" onClick={() => market.portal().then((r) => { window.location.href = r.url }).catch((e) => toast((e as Error).message, 'warn'))}>Manage subscription or cancel</button>
          : <div className="row gap wrap">
              {!IS_NATIVE_APP && <button type="button" className="btn ghost" onClick={() => setCardOpen(true)}>Change card</button>}
              <button type="button" className="btn ghost" onClick={() => setCancelOpen(true)}>Cancel subscription</button>
            </div>)}
        <CityPicker value={homePick} onChange={setHomePick} label="Home city" />
        {homePick !== p.metroId && (
          <div className="stack">
            <div className="dim sm">You picked {metroById(homePick).city}, {metroById(homePick).region}. Nothing changes until you save, and a home city can only be changed once every 30 days, so check it first.</div>
            <div className="row gap"><button type="button" className="btn" onClick={() => { setMetro(homePick) }}>Save home city</button><button type="button" className="btn ghost" onClick={() => setHomePick(p.metroId)}>Cancel</button></div>
          </div>
        )}
        <label>Account type<select value={p.role} onChange={(e) => { setRole(e.target.value as never); toast('Account type updated', 'ok') }}>
          <option value="hauler">Hauler</option><option value="customer">Homeowner / customer</option><option value="commercial">Business (builder, property manager)</option><option value="dumpster">Dumpster rental company</option>
        </select></label>
        {p.role === 'hauler' && !p.guest && <div className="dim sm">You see jobs, and get job alerts, within {Math.min(p.radius, maxRadius)} miles of {metroById(p.metroId).city}, in your state or province. Change your home city above to move that area.</div>}
        {p.terms && <div className="dim xs">Terms accepted {when(p.terms.at)}</div>}
      </div>

      {p.role === 'hauler' && !p.guest && rank >= tierRank('hauler') && (
        <div className="card form">
          <b className="stencil">Where you work</b>
          <p className="dim sm">Home city: {metroById(p.metroId).city}, up to {Math.min(p.radius, maxRadius)} miles. Add up to {Math.max(0, (p.areaLimit ?? 5) - 1 - areas.length)} more cities in {metroById(p.metroId).region}. You get job alerts and can bid in each one. You can change this list once every 30 days.</p>
          {areas.map((a) => (
            <div className="row between gap" key={a.metroId}>
              <span>{metroById(a.metroId).city}{a.active === false && <span className="dim xs"> · not covered by your plan right now</span>}</span>
              <span className="row gap">
                <select aria-label={`Radius for ${metroById(a.metroId).city}`} value={Math.min(a.radius, maxRadius)} onChange={(e) => setAreas((x) => x.map((y) => (y.metroId === a.metroId ? { ...y, radius: Number(e.target.value) } : y)))}>
                  {[5, 10, 15, 25].filter((r) => r <= maxRadius).map((r) => <option key={r} value={r}>{r} mi</option>)}
                </select>
                <button type="button" className="btn ghost" onClick={() => setAreas((x) => x.filter((y) => y.metroId !== a.metroId))}>Remove</button>
              </span>
            </div>
          ))}
          {areas.length < (p.areaLimit ?? 5) - 1 && (
            <div className="stack">
              <CityPicker value={newCity || p.metroId} onChange={(id) => setNewCity(id)} label="Add a city" />
              <button type="button" className="btn ghost" disabled={!newCity || newCity === p.metroId || areas.some((a) => a.metroId === newCity)} onClick={() => { setAreas((x) => [...x, { metroId: newCity, radius: Math.min(25, maxRadius) }]); setNewCity('') }}>Add this city</button>
            </div>
          )}
          <button type="button" className="btn" onClick={() => saveAreas(areas)}>Save cities</button>
        </div>
      )}

      {p.role === 'hauler' && rank >= tierRank('hauler') && (
        <>
          <h3 className="stencil">Public profile</h3>
          <div className="card form">
            {p.tier === 'crew' ? <div className="status ok">Your profile is featured on the Recommended Haulers page.</div> : <p className="dim sm">Businesses can find you in the haulers directory. Crew members are featured at the top. {!IS_NATIVE_APP && <Link to="/pricing">See Crew</Link>}</p>}
            <label>About your business<textarea rows={3} maxLength={300} value={pub.bio} onChange={(e) => setPub({ ...pub, bio: e.target.value })} placeholder="What you haul, how fast, what makes you the safe pick." /></label>
            <div><div className="stencil xs">SERVICES</div><div className="row wrap gap">{SERVICES.map((s) => <button type="button" key={s} className={`chip ${pub.services.includes(s) ? 'on' : ''}`} aria-pressed={pub.services.includes(s)} onClick={() => flip('services', s)}>{s}</button>)}</div></div>
            <div><div className="stencil xs">STATES AND PROVINCES YOU SERVE</div><div className="row wrap gap">{Object.entries(REGIONS).map(([k, v]) => <button type="button" key={k} className={`chip ${pub.states.includes(k) ? 'on' : ''}`} aria-pressed={pub.states.includes(k)} onClick={() => flip('states', k)}>{v}</button>)}</div></div>
            <label>Trucks and equipment<input value={pub.fleet} maxLength={80} onChange={(e) => setPub({ ...pub, fleet: e.target.value })} placeholder="e.g. 2 trucks, 16 ft dump trailer" /></label>
            {REMOTE && (
              <div>
                <div className="stencil xs">PHOTOS OF YOUR WORK ({(pub.photos ?? []).length}/6)</div>
                {!(LAUNCH_FREE || rank >= tierRank('pro')) ? <p className="dim sm">{!IS_NATIVE_APP && <Link to="/pricing">Work photos are a Pro feature.</Link>}</p> : (
                  <>
                    <div className="wphotos">{(pub.photos ?? []).map((u) => <span key={u} className="wph"><img src={u} alt="Your work" width="96" height="96" /><button type="button" className="icon-btn" aria-label="Remove photo" onClick={() => setPub({ ...pub, photos: (pub.photos ?? []).filter((x) => x !== u) })}>×</button></span>)}</div>
                    {(pub.photos ?? []).length < 6 && <label className="btn ghost">Add a photo<input type="file" accept="image/*" hidden onChange={async (e) => {
                      const f = e.target.files?.[0]; e.target.value = ''
                      if (!f) return
                      try { const url = await uploadPhoto(await shrink(f)); setPub((x) => ({ ...x, photos: [...(x.photos ?? []), url].slice(0, 6) })) } catch (ex) { toast((ex as Error).message || 'That photo could not be used. Try another.', 'warn') }
                    }} /></label>}
                    <p className="dim xs">Show real pictures of jobs you finished. Only your own uploads work. Save the public profile to publish changes.</p>
                  </>
                )}
              </div>
            )}
            <label className="agree"><input type="checkbox" checked={pub.insured} onChange={(e) => setPub({ ...pub, insured: e.target.checked })} /> <span>I carry business insurance (shown as self-reported)</span></label>
            <label className="agree"><input type="checkbox" checked={pub.licensed} onChange={(e) => setPub({ ...pub, licensed: e.target.checked })} /> <span>I hold the licenses required where I operate (shown as self-reported)</span></label>
            <button className="btn" onClick={() => savePub(pub)}>Save public profile</button>
          </div>
        </>
      )}
      {p.role === 'commercial' && <div className="card form"><b className="stencil">Business</b><div>{p.company}</div><div className="dim">{p.industry}</div></div>}

      <h3 className="stencil">Alerts: you pick the channel</h3>
      <p className="dim sm">Alerts are optional. Turn on only the channels you want, so you only get messages where you asked for them.</p>

      {!canEmail ? <Locked title="Email alerts" need="pro" note="Get new jobs in your inbox with Pro and above" /> : (
        <div className="card form">
          <b className="stencil">Email alerts</b>
          <label>Email address<input type="email" value={REMOTE ? p.email : email} readOnly={REMOTE} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
          <div className="consent">
            <label className="agree"><input type="checkbox" checked={emailOn} onChange={(e) => setEmailOn(e.target.checked)} /> <span>{EMAIL_CONSENT} <Link to="/privacy">Privacy Policy</Link></span></label>
          </div>
          {err.email && <div className="err" role="alert">{err.email}</div>}
          {p.consent.email && <div className="dim xs">Opted in {when(p.consent.email.at)}</div>}
          <button className="btn" onClick={saveEmail}>Save email settings</button>
        </div>
      )}

      {TEXT_ALERTS_LIVE && (!canSms ? <Locked title="Text alerts" need="crew" note={canEmail ? 'Crew can choose email, text or both' : 'Available on the Crew plan'} /> : (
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
      ))}

      {anyOn && (
        <div className="card form">
          <b className="stencil">What to alert me about</b>
          {cat('newListings', 'New jobs in my radius')}
          {cat('early', 'Early access jobs')}
          {cat('outbid', 'I got outbid')}
          {cat('wins', 'I won a job')}
        </div>
      )}

      {REMOTE ? (
        !p.guest && <div className="card form"><button className="btn ghost" onClick={() => { logout(); nav('/') }}>Sign out</button></div>
      ) : (
        <>
          <h3 className="stencil">Preview controls</h3>
          <div className="card form">
            <label>Switch plan to try features<select value={p.tier} onChange={(e) => setTier(e.target.value as never)}>{Object.entries(TIERS).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select></label>
            <div className="row gap wrap"><button className="btn ghost" onClick={() => { resetDemo(); toast('Listings reset', 'info') }}>Reset listings</button>{!p.guest && <button className="btn ghost" onClick={() => { logout(); nav('/') }}>Sign out</button>}</div>
          </div>
        </>
      )}
      {pushAvailable() && !p.guest && push !== null && (
        <div className="card form">
          <b className="stencil">Phone notifications</b>
          <p className="dim sm">{push === 'denied' ? 'Notifications are blocked for this app. Turn them on in your phone settings.' : 'Get a notification on this phone for new bids, wins, and jobs near you.'}</p>
          {push !== 'denied' && <button type="button" className="btn ghost" onClick={() => (push === 'on' ? disablePush().then(() => { setPush('off'); toast('Phone notifications off', 'ok') }) : enablePush().then((r) => { setPush(r); toast(r === 'on' ? 'Phone notifications on' : 'Notifications were not allowed', r === 'on' ? 'ok' : 'warn') })).catch((e) => toast((e as Error).message, 'warn'))}>{push === 'on' ? 'Turn off' : 'Turn on'}</button>}
        </div>
      )}
      {REMOTE && !p.guest && <ChangePassword />}
      {REMOTE && !p.guest && <BlockedList />}
      {REMOTE && !p.guest && <DeleteAccount />}
      {REMOTE && !p.guest && <div className="card form"><b className="stencil">Your data</b><p className="dim sm">Download every job you posted or did as a spreadsheet. It is yours, on every plan.</p><a className="btn ghost" href="/api/me/export" download>Download my jobs (CSV)</a></div>}
      <Modal open={cardOpen} onClose={() => setCardOpen(false)} title="Change your card">
        <SquareCard name={p.name} email={p.email} label="Save new card" onToken={async (token) => { await market.changeCard(token); setCardOpen(false); toast('Card updated', 'ok') }} />
      </Modal>
      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel your plan?">
        <p className="dim">Your plan keeps working until the end of the month you already paid for, then it stops and you will not be charged again.</p>
        <div className="row gap wrap">
          <button className="btn" onClick={() => market.cancelPlan().then(() => { setCancelOpen(false); toast('Cancelled. Your plan runs to the end of this month.', 'ok'); void refresh() }).catch((e) => toast((e as Error).message, 'warn'))}>Yes, cancel</button>
          <button className="btn ghost" onClick={() => setCancelOpen(false)}>Keep my plan</button>
        </div>
      </Modal>
    </div>
  )
}

/** Delete my account (the app stores require this to be inside the app). Needs the password and the word DELETE. */
function DeleteAccount() {
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState('')
  const [word, setWord] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true); setErr('')
    try {
      await auth.deleteAccount(pw)
      window.location.href = '/'
    } catch (e) {
      setErr(e instanceof ApiFail ? e.message : 'Something went wrong. Try again.')
      setBusy(false)
    }
  }
  return (
    <div className="card form">
      <b className="stencil">Delete my account</b>
      {!open ? (
        <>
          <p className="dim sm">This removes your sign-in, your name, phone, email alerts and photos. Open jobs you posted are cancelled. It cannot be undone. You cannot delete while a job is in progress, and a paid plan is cancelled first.</p>
          <button type="button" className="btn ghost" onClick={() => setOpen(true)}>Delete my account</button>
        </>
      ) : (
        <>
          <label>Your password<input type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setErr('') }} /></label>
          <label>Type DELETE to confirm<input value={word} autoCapitalize="characters" onChange={(e) => { setWord(e.target.value); setErr('') }} /></label>
          {err && <div className="err" role="alert">{err}</div>}
          <div className="row gap"><button type="button" className="btn" disabled={busy || !pw || word !== 'DELETE'} onClick={go}>Delete everything</button><button type="button" className="btn ghost" onClick={() => { setOpen(false); setPw(''); setWord(''); setErr('') }}>Keep my account</button></div>
        </>
      )}
    </div>
  )
}

/** People I blocked, with a way to undo it. Only shows when there is someone. */
function BlockedList() {
  const { toast } = useApp()
  const [list, setList] = useState<{ id: string; name: string }[]>([])
  useEffect(() => { market.blocks().then((r) => setList(r.blocks)).catch(() => setList([])) }, [])
  if (!list.length) return null
  return (
    <div className="card form">
      <b className="stencil">Blocked people</b>
      <p className="dim sm">You cannot bid on or hire each other. Unblock to allow it again.</p>
      {list.map((b) => (
        <div className="row between gap" key={b.id}>
          <span>{b.name}</span>
          <button type="button" className="btn ghost" onClick={() => market.unblock(b.id).then(() => { setList((x) => x.filter((y) => y.id !== b.id)); toast(`Unblocked ${b.name}`, 'ok') }).catch((e) => toast((e as Error).message, 'warn'))}>Unblock</button>
        </div>
      ))}
    </div>
  )
}

/** Change my password (the server signs every other device out). */
function ChangePassword() {
  const { toast } = useApp()
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (next !== again) return setErr('The two new passwords do not match.')
    setBusy(true); setErr('')
    try { await auth.changePassword(cur, next); toast('Password changed. Other devices were signed out.', 'ok'); setOpen(false); setCur(''); setNext(''); setAgain('') } catch (e) { setErr(e instanceof ApiFail ? e.message : 'Something went wrong. Try again.') } finally { setBusy(false) }
  }
  return (
    <div className="card form">
      <b className="stencil">Password</b>
      {!open ? <button type="button" className="btn ghost" onClick={() => setOpen(true)}>Change my password</button> : (
        <>
          <label>Current password<input type="password" autoComplete="current-password" value={cur} onChange={(e) => { setCur(e.target.value); setErr('') }} /></label>
          <label>New password (at least 10 characters)<input type="password" autoComplete="new-password" value={next} onChange={(e) => { setNext(e.target.value); setErr('') }} /></label>
          <label>New password again<input type="password" autoComplete="new-password" value={again} onChange={(e) => { setAgain(e.target.value); setErr('') }} /></label>
          {err && <div className="err" role="alert">{err}</div>}
          <div className="row gap"><button type="button" className="btn" disabled={busy || !cur || next.length < 10} onClick={save}>Save new password</button><button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button></div>
        </>
      )}
    </div>
  )
}

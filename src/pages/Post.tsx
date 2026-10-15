import { useEffect, useState } from 'react'
import CityPicker from '../components/CityPicker'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ACCESS, CATEGORIES, PLACES, PROJECT_TYPES, REPEATS, SIZES, MIN_PRICE, SPECIAL_ITEMS, dayStr, floorFor, pickupLabel, priceVerdict, suggestedPrice } from '../lib/data'
import { money } from '../lib/util'
import { useApp } from '../lib/store'
import Icon from '../components/Icon'
import { DISCLAIMER } from '../lib/legal'
import { REMOTE } from '../lib/api'
import { shrink } from '../lib/image'

/** "$1,200.50" -> "1200": keeps the dollars the person meant instead of gluing the cents on. */
const wholeDollars = (v: string) => v.replace(/[,$\s]/g, '').split('.')[0].replace(/\D/g, '')

export default function Post() {
  const { profile } = useApp()
  // connected mode: ask visitors to sign in before they spend time on the form and photos
  if (REMOTE && profile?.guest) {
    return (
      <div className="post">
        <h1 className="stencil title">Post a job</h1>
        <div className="card empty stack">
          <p><b>Create a free account to post a job.</b></p>
          <p className="dim">It takes a minute, and posting is always free. Confirm your email and you can post right away.</p>
          <div className="row gap wrap"><Link className="btn lg" to="/join?mode=up">Create a free account</Link><Link className="btn ghost lg" to="/join">I already have an account</Link><Link className="btn ghost lg" to="/jobs">Browse open jobs</Link></div>
        </div>
      </div>
    )
  }
  return <PostForm key={profile?.id} />
}

function PostForm() {
  const { profile, postListing, toast, setPhone } = useApp()
  const nav = useNavigate()
  const [qs] = useSearchParams()
  const [photos, setPhotos] = useState<string[]>([])
  const [title, setTitle] = useState(() => (qs.get('title') ?? '').slice(0, 60))
  const [desc, setDesc] = useState('')
  const [category, setCategory] = useState(CATEGORIES[0])
  const [size, setSize] = useState(SIZES[0])
  const [access, setAccess] = useState(ACCESS[0])
  const [metroId, setMetroId] = useState(() => (PLACES.some((m) => m.id === qs.get('metro')) ? (qs.get('metro') as string) : profile!.metroId))
  const [price, setPrice] = useState('')
  const [hours, setHours] = useState('48')
  const [special, setSpecial] = useState<string[]>([])
  const [pickup, setPickup] = useState<'any' | 'today' | 'tomorrow' | 'date'>('any')
  const [pickDate, setPickDate] = useState(dayStr(3))
  const [auto, setAuto] = useState('')
  const [digest, setDigest] = useState(false)
  const [rules, setRules] = useState(false)
  const [phone, setPhoneIn] = useState(profile!.phone)
  const [project, setProject] = useState(PROJECT_TYPES[0])
  const [repeat, setRepeat] = useState(REPEATS[0])
  const biz = profile!.role === 'commercial'
  const [err, setErr] = useState<Record<string, string>>({})
  const [pickedCity, setPickedCity] = useState(false)
  // the account loads a moment after the page does: until the person picks a city, follow their home city
  useEffect(() => {
    if (!pickedCity && !qs.get('metro') && profile && !profile.guest) setMetroId(profile.metroId)
  }, [pickedCity, profile, qs])
  const [busy, setBusy] = useState(false)

  const add = async (files: FileList | null) => {
    if (!files) return
    try {
      const out = await Promise.all([...files].slice(0, 6 - photos.length).map(shrink))
      setPhotos((p) => [...p, ...out].slice(0, 6))
    } catch {
      toast('Could not read that photo. Try a JPG or PNG.', 'warn')
    }
  }
  // "Hire fast": price and auto-hire both set to the going rate, so the first fair bid hires instantly
  const fastHire = () => {
    const want = suggestedPrice(size, category, access)
    setPrice(String(want))
    setAuto(String(want))
    if (pickup === 'any') setHours('4')
    toast(`Set to ${money(want)} with instant hire. The first hauler who bids under it is hired.`, 'ok')
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const er: Record<string, string> = {}
    if (!photos.length) er.photos = 'Add at least one photo so haulers can price it.'
    if (title.trim().length < 4) er.title = 'Give it a short title.'
    if (desc.trim().length < 10) er.desc = 'Tell haulers what is there (10+ characters).'
    const n = Number(price)
    if (!Number.isFinite(n) || n < MIN_PRICE) er.price = `The minimum price is ${money(MIN_PRICE)}. Nobody hauls for less.`
    else if (n > 5000) er.price = 'The most you can set is $5,000. For bigger jobs, post it in parts.'
    const pickupOn = pickup === 'any' ? undefined : pickup === 'today' ? dayStr(0) : pickup === 'tomorrow' ? dayStr(1) : pickDate
    if (pickup === 'date' && (pickDate < dayStr(0) || pickDate > dayStr(30))) er.pickup = 'Pick a day from today to 30 days out.'
    // the auction has to finish by the end of the pickup day
    if (pickupOn && Date.now() + Number(hours) * 3600000 > new Date(pickupOn + 'T23:59:59').getTime()) er.hours = 'The auction has to finish by the end of your pickup day. Pick a shorter auction.'
    if (!rules) er.rules = 'Please confirm the pile follows the rules.'
    if (phone.trim() && phone.replace(/\D/g, '').length < 10) er.phone = 'Enter a full phone number, or leave it blank to be contacted by email.'
    const autoN = auto === '' ? undefined : Number(auto)
    if (autoN !== undefined && (!Number.isFinite(autoN) || autoN > n || autoN < floorFor(n))) er.auto = `Auto-hire must be between ${money(floorFor(n))} and your price of ${money(n)}.`
    setErr(er)
    if (Object.keys(er).length) return
    if (!REMOTE && phone.trim() && phone !== profile!.phone) setPhone(phone)
    let id: string
    setBusy(true)
    try {
      id = await postListing({ phone, title: title.trim(), desc: desc.trim(), category: biz ? (project.startsWith('Post') || project.startsWith('Demo') ? 'Construction' : 'Commercial cleanout') : category, size, access, photos, special, pickupOn, autoAccept: autoN, digest, getItNow: Math.round(n), endsAt: Date.now() + Number(hours) * 3600000, metroId, commercial: biz ? { company: profile!.company || profile!.name, recurring: repeat } : undefined })
    } catch (ex) {
      toast((ex as Error).message, 'warn')
      return
    } finally {
      setBusy(false)
    }
    nav(`/my/${id}`)
  }

  return (
    <form className="post" onSubmit={submit} noValidate>
      <h1 className="stencil title">{biz ? 'Post a business job' : 'Post your junk'}</h1>
      <p className="dim">Add photos, set the most you'll pay, and haulers bid it down, and you pick.</p>
      <div className="card form">
        <div>
          <div className="stencil xs">PHOTOS</div>
          <div className="up">
            {photos.map((p, i) => (
              <div key={i} className="up-t"><img src={p} alt={`Upload ${i + 1}`} /><button type="button" className="icon-btn" onClick={() => setPhotos(photos.filter((_, j) => j !== i))} aria-label="Remove photo"><Icon n="x" s={14} /></button></div>
            ))}
            {photos.length < 6 && (
              <label className="up-add"><Icon n="camera" s={28} /><span>Add photos</span><input type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files)} /></label>
            )}
          </div>
          {err.photos && <div className="err" role="alert">{err.photos}</div>}
        </div>
        <label>What is it?<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Old couch and 2 chairs" maxLength={60} />{err.title && <span className="err">{err.title}</span>}</label>
        <label>Details<textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={4} placeholder="Where is it, how heavy, any stairs?" maxLength={500} />{err.desc && <span className="err">{err.desc}</span>}</label>
        <div className="three">
          {biz ? (
            <label>Project type<select value={project} onChange={(e) => setProject(e.target.value)}>{PROJECT_TYPES.map((c) => <option key={c}>{c}</option>)}</select></label>
          ) : (
            <label>Category<select value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.filter((c) => c !== 'Commercial cleanout').map((c) => <option key={c}>{c}</option>)}</select></label>
          )}
          <label>Size<select value={size} onChange={(e) => setSize(e.target.value)}>{SIZES.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Access<select value={access} onChange={(e) => setAccess(e.target.value)}>{ACCESS.map((c) => <option key={c}>{c}</option>)}</select></label>
        </div>
        {biz && <label>Does this repeat?<select value={repeat} onChange={(e) => setRepeat(e.target.value)}>{REPEATS.map((c) => <option key={c}>{c}</option>)}</select></label>}
        <fieldset className="special">
          <legend>Is any of this in the pile?</legend>
          <div className="row gap wrap">
            {SPECIAL_ITEMS.map((it) => (
              <label key={it.id} className={`chip ${special.includes(it.id) ? 'on' : ''}`}>
                <input type="checkbox" hidden checked={special.includes(it.id)} onChange={() => setSpecial((v) => (v.includes(it.id) ? v.filter((x) => x !== it.id) : [...v, it.id]))} />
                {it.label}
              </label>
            ))}
          </div>
          <p className="dim sm">Heads up: the dump sometimes charges extra for these. {special.length ? special.map((id) => SPECIAL_ITEMS.find((x) => x.id === id)!).map((it) => `${it.label}: ${it.fee}.`).join(' ') : 'Tick any that apply so haulers can price it right. Fees vary by location.'} Haulers set their own prices, so you may see higher bids if these are included.</p>
        </fieldset>
        <div className="three">
          <CityPicker value={metroId} onChange={(id) => { setPickedCity(true); setMetroId(id) }} label="Location" />
          <label>Auction length<select value={hours} onChange={(e) => setHours(e.target.value)}>{[[2, '2 hours'], [4, '4 hours'], [12, '12 hours'], [24, '24 hours'], [48, '48 hours'], [72, '72 hours']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>{err.hours && <span className="err">{err.hours}</span>}</label>
          <label>Get It Now price<div className="money"><span>$</span><input inputMode="numeric" value={price} onChange={(e) => setPrice(wholeDollars(e.target.value))} placeholder="140" /></div>{err.price && <span className="err">{err.price}</span>}</label>
        </div>
        {Number(price) >= MIN_PRICE && (() => {
          const want = suggestedPrice(size, category, access)
          const v = priceVerdict(Number(price), want)
          if (Number(price) > want * 2.5) return (
            <div className="pricecheck low" role="status">
              <b>That is a lot higher than usual</b>
              <span> Haulers typically charge about {money(want)} for a job like this. Check you did not type an extra zero. After you post, a price can only go up, never down, so if this is a typo fix it now (or cancel and post again before the first bid).</span>
              <button type="button" className="btn ghost sm-btn" onClick={() => setPrice(String(want))}>Use {money(want)}</button>
            </div>
          )
          return (
            <div className={`pricecheck ${v}`} role="status">
              <b>{v === 'good' ? 'Competitive price' : v === 'low' ? 'Lower than average' : 'Much lower than average'}</b>
              <span>{v === 'good' ? ` Haulers typically charge about ${money(want)} for a job like this, so you should get bids.` : ` This price is lower than average, so it may not get any bids. Haulers typically charge about ${money(want)} for a job like this. ${v === 'low' ? 'Some haulers may pass.' : 'Most haulers will skip it, because there is little profit after dump fees and fuel.'} If nobody bids, haulers can send you an offer, and you can raise your price any time.`}</span>
              {v !== 'good' && <button type="button" className="btn ghost sm-btn" onClick={() => setPrice(String(want))}>Use {money(want)}</button>}
            </div>
          )
        })()}
        <fieldset className="special">
          <legend>When do you need it gone?</legend>
          <div className="row gap wrap">
            {([['any', 'Any day'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['date', 'Pick a day']] as const).map(([v, t]) => (
              <label key={v} className={`chip ${pickup === v ? 'on' : ''}`}>
                <input type="radio" name="pickup" hidden checked={pickup === v} onChange={() => { setPickup(v); if (v === 'today') setHours('2'); else if (v === 'tomorrow') setHours('12'); else if (v === 'any') setHours('48') }} />
                {t}
              </label>
            ))}
            {pickup === 'date' && <input type="date" value={pickDate} min={dayStr(0)} max={dayStr(30)} onChange={(e) => setPickDate(e.target.value)} aria-label="Pickup day" />}
          </div>
          {err.pickup && <span className="err">{err.pickup}</span>}
          {pickup !== 'any' && <p className="dim sm">Haulers see {pickupLabel(pickup === 'today' ? dayStr(0) : pickup === 'tomorrow' ? dayStr(1) : pickDate)} on your job. The auction has to end before then, so short auctions are available.</p>}
        </fieldset>
        <div className="card fastcard">
          <b>Want it gone fast?</b>
          <span className="dim sm">Tap to price it at what haulers usually charge and hire the first fair bid on the spot.</span>
          <button type="button" className="btn ghost" onClick={fastHire}>Hire fast at the going rate · {money(suggestedPrice(size, category, access))}</button>
        </div>
        <label>Auto-hire (optional)<div className="money"><span>$</span><input inputMode="numeric" value={auto} onChange={(e) => setAuto(wholeDollars(e.target.value))} placeholder={price ? String(Math.round(Number(price) * 0.8)) : 'e.g. 120'} /></div>{err.auto && <span className="err">{err.auto}</span>}</label>
        <p className="dim sm">Auto-hire: the first hauler to bid this much or less is hired on the spot, no waiting. Leave blank to choose yourself. Haulers see this price, so it also brings bids faster.</p>
        <label>Your phone number (optional)<input inputMode="tel" value={phone} onChange={(e) => setPhoneIn(e.target.value)} placeholder="(555) 123-4567" />{err.phone && <span className="err">{err.phone}</span>}</label>
        <p className="dim sm">Optional. If you add it, only the hauler you hire sees it, after you hire them. If you leave it blank, they contact you by your account email (also shown only after hiring). Never shown on your listing.</p>
        <label className={`chip ${digest ? 'on' : ''}`}>
          <input type="checkbox" hidden checked={digest} onChange={() => setDigest((v) => !v)} />
          Send me the 3 lowest bids every 24 hours
        </label>
        {digest && <p className="dim sm">We send these by email if you turn on email alerts in Account. Nothing is sent unless you opt in there.</p>}
        <p className="dim sm">Get It Now is the most you'll pay. Any hauler can claim it instantly at that price until the first bid comes in. After that, bids go lower. When the auction ends you choose from the lowest bids, and if you do not, the lowest bid wins.</p>
        <label className="check">
          <input type="checkbox" checked={rules} onChange={(e) => { setRules(e.target.checked); setErr((x) => ({ ...x, rules: '' })) }} />
          <span>I confirm everything here is mine to get rid of, and none of it is hazardous waste (paint, chemicals, fuel, asbestos), medical waste, a firearm or ammunition, or stolen. <Link to="/terms" target="_blank">Rules</Link></span>
        </label>
        {err.rules && <span className="err">{err.rules}</span>}
        <button className="btn lg" type="submit" disabled={busy}>{busy ? 'Posting…' : 'Post it'}</button>
        <p className="dim xs">{DISCLAIMER}</p>
      </div>
    </form>
  )
}

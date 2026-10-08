import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ACCESS, CATEGORIES, METROS, PROJECT_TYPES, REPEATS, SIZES, SPECIAL_ITEMS, priceVerdict, suggestedPrice } from '../lib/data'
import { money } from '../lib/util'
import { useApp } from '../lib/store'
import Icon from '../components/Icon'
import { DISCLAIMER } from '../lib/legal'

function shrink(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onerror = () => rej(new Error('read'))
    r.onload = () => {
      const img = new Image()
      img.onerror = () => rej(new Error('img'))
      img.onload = () => {
        const k = Math.min(1, 900 / Math.max(img.width, img.height))
        const c = document.createElement('canvas')
        c.width = Math.round(img.width * k)
        c.height = Math.round(img.height * k)
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
        res(c.toDataURL('image/jpeg', 0.72))
      }
      img.src = String(r.result)
    }
    r.readAsDataURL(file)
  })
}

export default function Post() {
  const { profile, postListing, toast } = useApp()
  const nav = useNavigate()
  const [photos, setPhotos] = useState<string[]>([])
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [category, setCategory] = useState(CATEGORIES[0])
  const [size, setSize] = useState(SIZES[0])
  const [access, setAccess] = useState(ACCESS[0])
  const [metroId, setMetroId] = useState(profile!.metroId)
  const [price, setPrice] = useState('')
  const [hours, setHours] = useState('48')
  const [special, setSpecial] = useState<string[]>([])
  const [project, setProject] = useState(PROJECT_TYPES[0])
  const [repeat, setRepeat] = useState(REPEATS[0])
  const biz = profile!.role === 'commercial'
  const [err, setErr] = useState<Record<string, string>>({})

  const add = async (files: FileList | null) => {
    if (!files) return
    try {
      const out = await Promise.all([...files].slice(0, 6 - photos.length).map(shrink))
      setPhotos((p) => [...p, ...out].slice(0, 6))
    } catch {
      toast('Could not read that photo. Try a JPG or PNG.', 'warn')
    }
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const er: Record<string, string> = {}
    if (!photos.length) er.photos = 'Add at least one photo so haulers can price it.'
    if (title.trim().length < 4) er.title = 'Give it a short title.'
    if (desc.trim().length < 10) er.desc = 'Tell haulers what is there (10+ characters).'
    const n = Number(price)
    if (!Number.isFinite(n) || n < 20) er.price = 'Get It Now price must be $20 or more.'
    setErr(er)
    if (Object.keys(er).length) return
    const id = postListing({ title: title.trim(), desc: desc.trim(), category: biz ? (project.startsWith('Post') || project.startsWith('Demo') ? 'Construction' : 'Commercial cleanout') : category, size, access, photos, special, getItNow: Math.round(n), endsAt: Date.now() + Number(hours) * 3600000, metroId, commercial: biz ? { company: profile!.company || profile!.name, recurring: repeat } : undefined })
    nav(`/my/${id}`)
  }

  return (
    <form className="post" onSubmit={submit} noValidate>
      <h1 className="stencil title">{biz ? 'Post a business job' : 'Post your junk'}</h1>
      <p className="dim">Add photos, set the most you'll pay, and haulers bid it down. Lowest bid wins.</p>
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
          <label>Location<select value={metroId} onChange={(e) => setMetroId(e.target.value)}>{METROS.map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region}</option>)}</select></label>
          <label>Auction length<select value={hours} onChange={(e) => setHours(e.target.value)}><option value="24">24 hours</option><option value="48">48 hours</option><option value="72">72 hours</option></select></label>
          <label>Get It Now price<div className="money"><span>$</span><input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} placeholder="140" /></div>{err.price && <span className="err">{err.price}</span>}</label>
        </div>
        {Number(price) >= 20 && (() => {
          const want = suggestedPrice(size, category, access)
          const v = priceVerdict(Number(price), want)
          return (
            <div className={`pricecheck ${v}`} role="status">
              <b>{v === 'good' ? 'Competitive price' : v === 'low' ? 'On the low side' : 'Probably too low'}</b>
              <span>{v === 'good' ? ` Haulers typically charge about ${money(want)} for a job like this, so you should get bids.` : ` Haulers typically charge about ${money(want)} for a job like this. ${v === 'low' ? 'Haulers may pass.' : 'Most haulers will skip it, because there is no profit after dump fees and fuel.'} If nobody bids, haulers can send you an offer, and you can raise your price any time.`}</span>
              {v !== 'good' && <button type="button" className="btn ghost sm-btn" onClick={() => setPrice(String(want))}>Use {money(want)}</button>}
            </div>
          )
        })()}
        <p className="dim sm">Get It Now is the most you'll pay. Any hauler can claim it instantly at that price until the first bid comes in. After that, bids go lower and the lowest bid wins.</p>
        <button className="btn lg" type="submit">Post it</button>
        <p className="dim xs">{DISCLAIMER}</p>
      </div>
    </form>
  )
}

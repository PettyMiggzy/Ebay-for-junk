import { useEffect, useState } from 'react'
import CityPicker from '../components/CityPicker'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiFail, auth, REMOTE } from '../lib/api'
import { EMAIL_CONSENT, LEGAL_VERSION } from '../lib/legal'
import { } from '../lib/data'
import { useSeo } from '../lib/seo'
import { useApp } from '../lib/store'

type Mode = 'in' | 'up' | 'forgot'

/** Real sign-in against the server. Only reachable when the site is built with VITE_REMOTE=1. */
export default function SignIn() {
  useSeo('Sign in', 'Sign in to Junk Junkies.', { noindex: true })
  const nav = useNavigate()
  const { refresh } = useApp()
  const [sp] = useSearchParams()
  const [mode, setMode] = useState<Mode>(sp.get('mode') === 'up' ? 'up' : 'in')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [role, setRole] = useState<'customer' | 'hauler' | 'commercial' | 'dumpster'>(['hauler', 'commercial', 'dumpster'].includes(sp.get('role') ?? '') ? (sp.get('role') as 'hauler') : 'customer')
  const [metro, setMetro] = useState('dal')
  const [radius, setRadius] = useState(25)
  const [alerts, setAlerts] = useState(false)   // express consent: the box starts empty
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [already, setAlready] = useState(false)
  const [sentTo, setSentTo] = useState('')

  useEffect(() => {
    if (REMOTE) auth.status().then((s) => setAlready(s.signedIn)).catch(() => {})
  }, [])

  if (!REMOTE) {
    return (
      <div className="welcome wide">
        <h1 className="center home-h1">Sign-in opens soon</h1>
        <p className="center dim">Accounts are not open yet. You can explore the whole site without one. <Link to="/">Back to jobs</Link></p>
      </div>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setErr('')
    if (mode === 'up' && password !== confirm) { setErr('The two passwords do not match. Type the same one in both boxes.'); return }
    setBusy(true)
    try {
      if (mode === 'forgot') {
        const r = await auth.forgot(email)
        setSentTo(r.message)
        return
      }
      if (mode === 'in') await auth.login(email, password)
      else await auth.signup({ email, password, name: name.trim(), role, metro_id: metro, ...(role === 'hauler' ? { radius_mi: radius } : {}), alerts, terms_version: LEGAL_VERSION })
      await refresh()
      const next = sp.get('next') ?? ''
      nav(/^\/[A-Za-z0-9_\-/]*$/.test(next) && !next.startsWith('//') ? next : '/dashboard')   // back to the page they came from (only a plain path on this site)
    } catch (x) {
      setErr(x instanceof ApiFail ? x.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="welcome wide">
      <h1 className="center home-h1">{mode === 'in' ? 'Sign in' : mode === 'forgot' ? 'Reset your password' : 'Create your account'}</h1>
      {already && <p className="center dim">You are already signed in on this device. <Link to="/dashboard">Go to your dashboard</Link></p>}
      <form className="card form" onSubmit={submit}>
        {mode === 'up' && (
          <>
            <div className="picks">
              <button type="button" className={`pick ${role === 'hauler' ? 'on' : ''}`} onClick={() => setRole('hauler')}><b className="stencil">I haul junk</b><span className="dim sm">Browse and bid on jobs</span></button>
              <button type="button" className={`pick ${role === 'customer' ? 'on' : ''}`} onClick={() => setRole('customer')}><b className="stencil">I have junk</b><span className="dim sm">Post it and get bids</span></button>
              <button type="button" className={`pick ${role === 'commercial' ? 'on' : ''}`} onClick={() => setRole('commercial')}><b className="stencil">I run a business</b><span className="dim sm">Builders, property managers</span></button>
              <button type="button" className={`pick ${role === 'dumpster' ? 'on' : ''}`} onClick={() => setRole('dumpster')}><b className="stencil">I rent dumpsters</b><span className="dim sm">Free page for your company</span></button>
            </div>
            <label>Your name or company<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoComplete="name" /></label>
            <CityPicker value={metro} onChange={setMetro} label={role === 'hauler' ? 'Your home city' : 'Your city'} />
            {role === 'hauler' && (
              <label>How far will you haul and get job alerts?<select value={radius} onChange={(e) => setRadius(Number(e.target.value))}>
                {[10, 15, 25].map((r) => <option key={r} value={r}>{r} miles from your home city</option>)}
              </select><span className="dim xs">You can add more cities in Account after you sign up.</span></label>
            )}
          </>
        )}
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} required autoComplete="email" /></label>
        {mode !== 'forgot' && <label>Password<input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} minLength={mode === 'up' ? 10 : 1} maxLength={128} required autoComplete={mode === 'up' ? 'new-password' : 'current-password'} />
          {mode === 'up' && <span className="dim xs">At least 10 characters.</span>}
        </label>}
        {mode === 'up' && <label>Type the password again<input type={showPw ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={10} maxLength={128} required autoComplete="new-password" /></label>}
        {mode !== 'forgot' && <label className="agree"><input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} /> <span>Show what I type</span></label>}
        {mode === 'up' && (
          <>
            <label className="agree"><input type="checkbox" checked={alerts} onChange={(e) => setAlerts(e.target.checked)} /> <span>{EMAIL_CONSENT} <Link to="/privacy">Privacy Policy</Link></span></label>
            <label className="agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required /> <span>I agree to the <Link to="/terms" target="_blank">Terms of Service</Link> and <Link to="/privacy" target="_blank">Privacy Policy</Link>.</span></label>
          </>
        )}
        {err && <p role="alert" className="err">{err}</p>}
        {sentTo && <p role="status" className="dim">{sentTo}</p>}
        <button className="btn lg" type="submit" disabled={busy || (mode === 'up' && !agree)}>{busy ? 'One moment…' : mode === 'in' ? 'Sign in' : mode === 'forgot' ? 'Email me a reset link' : 'Create account'}</button>
        {mode === 'in' && <button type="button" className="linkish" onClick={() => { setMode('forgot'); setErr(''); setSentTo('') }}>Forgot your password?</button>}
        <button type="button" className="linkish" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setErr(''); setSentTo('') }}>
          {mode === 'up' ? 'Already have an account? Sign in' : mode === 'forgot' ? 'Back to sign in' : 'New here? Create an account'}
        </button>
      </form>
    </div>
  )
}

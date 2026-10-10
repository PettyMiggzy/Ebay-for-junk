import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiFail, auth } from '../lib/api'
import { useSeo } from '../lib/seo'
import { useApp } from '../lib/store'

/** The page behind the link in the "confirm your email" message. */
export function VerifyEmail() {
  useSeo('Confirm your email', 'Confirm your email address.', { noindex: true })
  const [qs] = useSearchParams()
  const { refresh } = useApp()
  const [state, setState] = useState<'working' | 'ok' | 'bad'>('working')
  const [msg, setMsg] = useState('')
  useEffect(() => {
    const token = qs.get('token') ?? ''
    auth.verify(token).then(() => { setState('ok'); void refresh() }).catch((e) => { setMsg(e instanceof ApiFail ? e.message : 'Something went wrong. Try again.'); setState('bad') })
  }, [qs, refresh])
  return (
    <div className="welcome wide">
      <h1 className="center home-h1">{state === 'ok' ? 'Email confirmed' : state === 'bad' ? 'That link did not work' : 'One moment…'}</h1>
      {state === 'ok' && <p className="center">You can post jobs and bid now. <Link to="/dashboard">Go to your dashboard</Link></p>}
      {state === 'bad' && <p className="center dim">{msg} Sign in and use "Send it again" at the top of the page.</p>}
    </div>
  )
}

/** The page behind the link in the password reset message. */
export function ResetPassword() {
  useSeo('Choose a new password', 'Choose a new password.', { noindex: true })
  const [qs] = useSearchParams()
  const nav = useNavigate()
  const { refresh } = useApp()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (pw !== pw2) { setErr('The two passwords do not match. Type the same one in both boxes.'); return }
    setBusy(true)
    setErr('')
    try {
      await auth.reset(qs.get('token') ?? '', pw)
      await refresh()
      nav('/dashboard')
    } catch (x) {
      setErr(x instanceof ApiFail ? x.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="welcome wide">
      <h1 className="center home-h1">Choose a new password</h1>
      <form className="card form" onSubmit={submit}>
        <label>New password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={10} maxLength={128} required autoComplete="new-password" /><span className="dim xs">At least 10 characters.</span></label>
        <label>Type it again<input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} minLength={10} maxLength={128} required autoComplete="new-password" /></label>
        {err && <p role="alert" className="err">{err}</p>}
        <button className="btn lg" type="submit" disabled={busy}>{busy ? 'One moment…' : 'Save password'}</button>
      </form>
    </div>
  )
}

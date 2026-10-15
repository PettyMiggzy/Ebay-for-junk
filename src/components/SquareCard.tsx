import { useEffect, useRef, useState } from 'react'
import { market } from '../lib/api'

/** Square's card form. The card number never reaches this site: Square's own fields turn it into a one-time token. */
type SquareCardObj = { attach: (sel: string) => Promise<void>; tokenize: (d?: unknown) => Promise<{ status: string; token?: string; errors?: { message?: string }[] }>; destroy: () => Promise<void> }

const loadScript = (src: string) =>
  new Promise<void>((res, rej) => {
    const have = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`)
    if (have && (window as unknown as { Square?: unknown }).Square) return res()
    const s = have ?? document.createElement('script')
    s.src = src
    s.onload = () => res()
    s.onerror = () => rej(new Error('The card form could not load. Check your connection and try again.'))
    if (!have) document.head.appendChild(s)
  })

export default function SquareCard({ name, email, label, onToken }: { amount?: number; name: string; email: string; label: string; onToken: (token: string) => Promise<void> }) {
  const card = useRef<SquareCardObj | null>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    let dead = false
    ;(async () => {
      try {
        const cfg = await market.billingConfig()
        await loadScript(cfg.sandbox ? 'https://sandbox.web.squarecdn.com/v1/square.js' : 'https://web.squarecdn.com/v1/square.js')
        const Sq = (window as unknown as { Square: { payments: (a: string, l: string) => { card: () => Promise<SquareCardObj> } } }).Square
        const c = await Sq.payments(cfg.applicationId, cfg.locationId).card()
        await c.attach('#sq-card')
        if (dead) return void c.destroy()
        card.current = c
        setReady(true)
      } catch (e) {
        if (!dead) setErr((e as Error).message || 'The card form could not load.')
      }
    })()
    return () => { dead = true; void card.current?.destroy(); card.current = null }
  }, [])
  const pay = async () => {
    if (!card.current || busy) return
    setBusy(true); setErr('')
    try {
      const r = await card.current.tokenize({ intent: 'STORE',   // Square refuses an amount or currency with the STORE intent (found in real sandbox tests)
        customerInitiated: true, sellerKeyedIn: false, billingContact: { givenName: name, email } })
      if (r.status !== 'OK' || !r.token) throw new Error(r.errors?.[0]?.message || 'The card was not accepted. Check the details and try again.')
      await onToken(r.token)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="stack">
      <div id="sq-card" aria-label="Card details" />
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn lg" disabled={!ready || busy} onClick={() => void pay()}>{busy ? 'Working…' : label}</button>
      <p className="dim xs">Card details go straight to Square. Junk Junkies never sees or stores your card number.</p>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { IS_NATIVE_APP } from '../lib/launch'
import { timeLimit } from '../lib/api'

interface Msg { role: 'user' | 'assistant'; content: string }
const KEY = 'jj_chat_v1'
const GREETING: Msg = { role: 'assistant', content: "Hi! I'm the Junk Junkies AI assistant. Ask me how bidding works" + (IS_NATIVE_APP ? ' or how to get started.' : ', what the plans cost, or how to get started.') }
const QUICK = IS_NATIVE_APP ? ['How does bidding work?', 'Do you verify haulers?', 'How do I post a job?'] : ['How does bidding work?', 'What do the plans cost?', 'Do you verify haulers?', 'How do I get featured?']

const load = (): Msg[] => {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
    if (Array.isArray(v) && v.length) return v.slice(-30)
  } catch {
    /* ignore */
  }
  return [GREETING]
}

export default function ChatWidget() {
  const [enabled, setEnabled] = useState(false)
  const [email, setEmail] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>(load)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  // one-time permission before anything typed here is sent to the AI service (Apple App Review Guideline 5.1.2(i): disclose and ask before sharing personal data with third-party AI)
  const [agreed, setAgreed] = useState(() => { try { return localStorage.getItem('jj_chat_ok') === '1' } catch { return false } })
  const agree = () => { setAgreed(true); try { localStorage.setItem('jj_chat_ok', '1') } catch { /* private mode: asked again next visit */ } }
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch('/api/chat').then((r) => (r.ok ? r.json() : null)).then((j) => { setEnabled(!!j?.enabled); setEmail(typeof j?.email === 'string' ? j.email : null) }).catch(() => setEnabled(false))
  }, [])

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(msgs))
    } catch {
      /* ignore */
    }
    end.current?.scrollIntoView({ block: 'end' })
  }, [msgs, busy, open])

  useEffect(() => {
    if (!open) return
    input.current?.focus()
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open])

  const send = async (raw: string) => {
    const t = raw.trim().slice(0, 600)
    if (!t || busy) return
    const next = [...msgs, { role: 'user', content: t } as Msg]
    setMsgs(next)
    setText('')
    setErr('')
    setBusy(true)
    try {
      const tm = timeLimit(45000)
      const r = await fetch('/api/chat', {
        signal: tm.signal,
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: next.filter((m) => m !== GREETING).slice(-10), in_app: IS_NATIVE_APP }),
      })
      const j = await r.json().catch(() => ({})).finally(() => tm.clear())
      if (!r.ok) throw new Error(r.status === 429 ? j.message || 'Please slow down a moment.' : r.status === 503 ? 'Chat is not available right now. Please try again later.' : 'Something went wrong. Please try again.')
      setMsgs([...next, { role: 'assistant', content: String(j.reply ?? '') }])
    } catch (e) {
      setErr(e instanceof TypeError || (e as Error)?.name === 'AbortError' ? 'Could not reach chat. Check your connection and try again.' : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!enabled) return null
  return (
    <>
      {!open && (
        <button className="chat-fab" onClick={() => setOpen(true)} aria-label="Open chat support">
          <Icon n="chat" s={22} /> <span>Help</span>
        </button>
      )}
      {open && (
        <section className="chat" role="dialog" aria-label="Junk Junkies AI assistant">
          <header className="chat-h">
            <div><b className="stencil">Junk Junkies Assistant</b> <span className="badge b-pro">AI</span></div>
            <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close chat"><Icon n="x" /></button>
          </header>
          <div className="chat-b" aria-live="polite">
            {msgs.map((m, i) => <div key={i} className={`bub ${m.role}`}>{m.content}</div>)}
            {busy && <div className="bub assistant typing" aria-label="Assistant is typing"><i /><i /><i /></div>}
            {err && <div className="err" role="alert">{err}</div>}
            {agreed && msgs.length <= 1 && !busy && <div className="row wrap gap">{QUICK.map((q) => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}</div>}
            <div ref={end} />
          </div>
          {!agreed ? (
            <div className="chat-f stack">
              <p className="dim sm">What you type here is sent to an AI service provider so it can write a reply. Please do not type card numbers, passwords or other private details. Tap Agree to start.</p>
              <button type="button" className="btn" onClick={agree}>I agree, start chat</button>
            </div>
          ) : (
          <form className="chat-f" onSubmit={(e) => { e.preventDefault(); send(text) }}>
            <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask a question…" maxLength={600} aria-label="Your message" />
            <button className="btn" type="submit" disabled={busy || !text.trim()}>Send</button>
          </form>
          )}
          {email && (
            <a className="chat-mail" href={`mailto:${email}?subject=${encodeURIComponent('Junk Junkies question')}&body=${encodeURIComponent('Hi Junk Junkies team,\n\n' + (msgs.filter((m) => m.role === 'user').slice(-1)[0]?.content ?? '') + '\n')}`}>Email the team</a>
          )}
          <p className="chat-n">AI assistant. It can make mistakes and can't access accounts. Don't share card numbers or private info. Not legal advice.</p>
        </section>
      )}
    </>
  )
}

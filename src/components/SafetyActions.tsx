import { useState } from 'react'
import { ApiFail, market, REMOTE } from '../lib/api'
import { useApp } from '../lib/store'
import { Modal } from './ui'

/**
 * Report a page (hauler profile or dumpster company) and block a person. The app stores require both for user-made content.
 * Shows only when connected to the server and signed in. Blocking works by account (a bidder or hauler) or by job (that job's customer).
 */
export default function SafetyActions({ report, block, name }: { report?: { kind: 'hauler' | 'dumpster'; id: string }; block?: { account_id?: string; listing_id?: string }; name: string }) {
  const { profile, toast, refresh } = useApp()
  const [reportOpen, setReportOpen] = useState(false)
  const [blockOpen, setBlockOpen] = useState(false)
  const [reason, setReason] = useState('prohibited')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (!REMOTE || !profile || profile.guest) return null
  const fail = (e: unknown) => setErr(e instanceof ApiFail ? e.message : 'Something went wrong. Try again.')
  const sendReport = async () => {
    if (!report) return
    setBusy(true); setErr('')
    try { await market.reportPage(report.kind, report.id, reason, note); setReportOpen(false); setNote(''); toast('Thanks. We will review this.', 'ok') } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const doBlock = async () => {
    if (!block) return
    setBusy(true); setErr('')
    try { await market.block(block); setBlockOpen(false); toast(`Blocked ${name}. You can undo this in Account.`, 'ok'); await refresh() } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return (
    <>
      <div className="row gap wrap">
        {report && <button type="button" className="link" onClick={() => { setErr(''); setReportOpen(true) }}>Report</button>}
        {block && <button type="button" className="link" onClick={() => { setErr(''); setBlockOpen(true) }}>Block</button>}
      </div>
      <Modal open={reportOpen} onClose={() => setReportOpen(false)} title={`Report ${name}`}>
        <p className="dim sm">Tell us what is wrong. We review reports and take down pages that break our rules.</p>
        <label className="fl">Reason<select value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="prohibited">Illegal, hazardous or offensive</option>
          <option value="scam">Looks like a scam or fake</option>
          <option value="wrong_info">The information or photos are wrong</option>
          <option value="other">Something else</option>
        </select></label>
        <textarea className="offer-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you see? (optional)" aria-label="Details" />
        {err && <div className="err" role="alert">{err}</div>}
        <div className="row gap"><button className="btn" disabled={busy} onClick={sendReport}>Send report</button><button className="btn ghost" onClick={() => setReportOpen(false)}>Cancel</button></div>
      </Modal>
      <Modal open={blockOpen} onClose={() => setBlockOpen(false)} title={`Block ${name}?`}>
        <p className="dim sm">From now on you cannot bid on or hire each other, and their jobs or bids stop showing up for you. A bid already placed stays on the job until the auction ends (it will not win by default if you blocked the bidder). Jobs already hired stay as they are. You can undo this in Account.</p>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="row gap"><button className="btn" disabled={busy} onClick={doBlock}>Block</button><button className="btn ghost" onClick={() => setBlockOpen(false)}>Cancel</button></div>
      </Modal>
    </>
  )
}

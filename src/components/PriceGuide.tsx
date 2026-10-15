import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiFail, market, type ServerPriceGuide } from '../lib/api'
import { LAUNCH_FREE, IS_NATIVE_APP } from '../lib/launch'
import { money } from '../lib/util'
import { useApp } from '../lib/store'

/** What similar jobs in this city really hired for (real hired prices only; hidden until there are enough jobs). Free during the launch, Pro after it. */
export default function PriceGuide({ listingId }: { listingId: string }) {
  const { profile } = useApp()
  const allowed = LAUNCH_FREE || profile?.tier === 'pro' || profile?.tier === 'crew'
  const [g, setG] = useState<ServerPriceGuide | null>(null)
  useEffect(() => {
    if (!allowed || !profile || profile.guest || profile.role !== 'hauler') return
    let live = true
    market.priceGuide(listingId).then((r) => { if (live) setG(r.guide) }).catch((e) => { if (live && !(e instanceof ApiFail)) setG(null) })
    return () => { live = false }
  }, [listingId, allowed, profile?.id, profile?.role])
  if (!profile || profile.guest || profile.role !== 'hauler') return null
  if (!allowed) return IS_NATIVE_APP ? null : <Link className="link" to="/pricing">Price guide (what similar jobs hired for) is a Pro feature</Link>
  if (!g) return null
  if (!g.enough) return <div className="dim xs">Price guide: not enough finished jobs like this in this city yet.</div>
  return (
    <div className="status ok" role="note">
      <b>Price guide:</b> {g.category} jobs in {g.city} usually hire for about {money(g.median_cents / 100)} (most between {money(g.low_cents / 100)} and {money(g.high_cents / 100)}), from {g.jobs} jobs in the last 6 months. Dump fees and distance change this, so use it as a hint, not a rule.
    </div>
  )
}

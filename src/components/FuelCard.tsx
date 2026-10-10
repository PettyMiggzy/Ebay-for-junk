import { UPSIDE_URL } from '../lib/legal'

/** Gas savings tip for haulers. Our Upside referral link, with the disclosure that we may be paid if they sign up. */
export default function FuelCard() {
  return (
    <section className="card stack">
      <b className="stencil">Save on gas</b>
      <p className="dim sm">Hauling burns fuel. Upside is a free app that pays cash back at gas stations; offers depend on where you fill up. We may earn a referral reward if you sign up through our link, at no cost to you.</p>
      <a className="btn ghost" href={UPSIDE_URL} target="_blank" rel="noopener noreferrer sponsored">Get Upside cash back</a>
    </section>
  )
}

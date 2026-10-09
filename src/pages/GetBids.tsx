import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { METROS, SIZES, suggestedPrice } from '../lib/data'
import { DISCLAIMER } from '../lib/legal'
import { useSeo } from '../lib/seo'
import { money } from '../lib/util'
import { Stripe } from '../components/ui'

export default function GetBids() {
  useSeo('Get your junk hauled. Free to post, haulers bid', 'Post your junk for free. Local haulers bid and you pick the one you like. Serving the USA and Canada.')
  const nav = useNavigate()
  const [what, setWhat] = useState('')
  const [metro, setMetro] = useState('dal')
  const go = (e: React.FormEvent) => {
    e.preventDefault()
    nav(`/post?${new URLSearchParams({ title: what.trim().slice(0, 60), metro }).toString()}`)
  }
  return (
    <div className="landing">
      <section className="center">
        <h1 className="stencil title">Junk gone. Pick your price.</h1>
        <p className="lead">Post it free. Local haulers bid. You choose.</p>
        <form className="card form" onSubmit={go}>
          <label>What needs to go?<input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="e.g. old couch and a mattress" maxLength={60} /></label>
          <label>Where?<select value={metro} onChange={(e) => setMetro(e.target.value)}>{METROS.map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region}</option>)}</select></label>
          <button className="btn lg" type="submit">Get bids</button>
          <p className="dim xs">Free to post. Your phone number is shared only with the hauler you hire, after you hire them.</p>
        </form>
      </section>
      <Stripe />
      <section>
        <h2 className="stencil">How it works</h2>
        <div className="grid3">
          <div className="card"><div className="step-n">1</div><b className="stencil">Add photos</b><p className="dim">Show what is there, say how you will pay at most, and when you need it gone.</p></div>
          <div className="card"><div className="step-n">2</div><b className="stencil">Haulers bid</b><p className="dim">They bid your price down. You can accept any bid, or let the clock run.</p></div>
          <div className="card"><div className="step-n">3</div><b className="stencil">You pick</b><p className="dim">Call your hauler, set the time, and pay them directly.</p></div>
        </div>
      </section>
      <section>
        <h2 className="stencil">What haulers usually charge</h2>
        <p className="dim">Going rates, so you know what to expect. Haulers set their own prices and bids decide the final price.</p>
        <ul className="feat">{SIZES.map((s) => <li key={s}>{s}: about {money(suggestedPrice(s, 'Furniture', 'Curbside'))}</li>)}</ul>
        <p className="dim sm">Some items cost extra at the dump, like fridges, A/C units, tires and mattresses. You can tick them when you post so haulers price them in. <Link to="/pricing">Hauling for a living? See hauler plans.</Link></p>
      </section>
      <p className="dim xs">{DISCLAIMER}</p>
    </div>
  )
}

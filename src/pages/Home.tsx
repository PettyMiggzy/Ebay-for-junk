import { Link } from 'react-router-dom'
import { FAQ } from '../lib/faq'
import { useSeo } from '../lib/seo'
import { useApp } from '../lib/store'
import Landing from './Landing'
import Icon from '../components/Icon'

export default function Home() {
  const { profile } = useApp()
  useSeo('Junk removal bids across the USA and Canada', 'Post your junk, local haulers bid it down, and the lowest bid wins. Also recommended haulers, commercial cleanup and dumpster rentals. Serving the USA and Canada.', {
    jsonLd: { '@context': 'https://schema.org', '@graph': [
      { '@type': 'Organization', name: 'Junk Junkies', areaServed: ['US', 'CA'] },
      { '@type': 'WebSite', name: 'Junk Junkies' },
      { '@type': 'FAQPage', mainEntity: FAQ.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
    ] },
  })
  const hauler = profile?.role === 'hauler'
  return (
    <div className="welcome wide">
      <video className="logo-anim" autoPlay muted playsInline poster="/img/logo-anim-poster.jpg" aria-label="Junk Junkies animated logo">
        <source src="/video/logo-anim.mp4" type="video/mp4" />
        <source src="/video/logo-anim.webm" type="video/webm" />
      </video>
      <h1 className="center home-h1">Post your junk. Haulers bid it down. Lowest bid wins.</h1>
      <p className="center dim">Serving the USA and Canada</p>
      <div className="cta-grid">
        <Link className="btn lg" to={hauler ? '/jobs' : '/post'}>{hauler ? 'Browse jobs' : 'Post your junk'}</Link>
        <Link className="btn ghost lg" to={hauler ? '/post' : '/jobs'}>{hauler ? 'Post your junk' : 'Browse jobs'}</Link>
        <Link className="btn ghost lg" to="/haulers"><Icon n="truck" s={18} /> Recommended haulers</Link>
        <Link className="btn ghost lg" to="/dumpsters">Dumpster rentals</Link>
      </div>
      <p className="center dim sm"><Link to="/pricing">See plans</Link> · <Link to="/join">Create an account (optional)</Link></p>
      <Landing />
    </div>
  )
}

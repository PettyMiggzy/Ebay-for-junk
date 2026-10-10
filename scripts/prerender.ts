// Runs after `vite build`. Writes a real HTML file per public route (with its own title, description,
// social tags and readable content) so search engines and link previews do not depend on JavaScript.
// React replaces the static content when the app loads.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { METROS, metroSlug } from '../src/lib/data'
import { DUMP_OPTIONS } from '../src/lib/dumpOptions'
import { FAQ } from '../src/lib/faq'
import { DISCLAIMER } from '../src/lib/legal'

const site = (process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '')
const tpl = readFileSync('dist/index.html', 'utf8')
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

interface Page { path: string; title: string; desc: string; h1: string; body: string; jsonLd?: unknown }
const faqLd = (items: typeof FAQ) => ({ '@type': 'FAQPage', mainEntity: items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) })
const faqHtml = (items: typeof FAQ) => items.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')
const cityLinks = METROS.map((m) => `<a href="/junk-removal/${metroSlug(m)}">${esc(m.city)}, ${m.region}</a>`).join(' · ')

const pages: Page[] = [
  {
    path: '/', title: 'Junk Junkies | Junk removal bids across the USA and Canada',
    desc: 'Post your junk, local haulers bid it down, and you pick the winner. Also recommended haulers, commercial cleanup and dumpster rentals. Serving the USA and Canada.',
    h1: 'Post your junk. Haulers bid it down. You pick.',
    body: `<p>Junk Junkies is a marketplace for junk removal across the USA and Canada. Customers post photos, local haulers bid, and the customer picks.</p><h2>Junk removal near you</h2><p>${cityLinks}</p><h2>Questions</h2>${faqHtml(FAQ)}`,
    jsonLd: { '@context': 'https://schema.org', '@graph': [{ '@type': 'Organization', name: 'Junk Junkies', areaServed: ['US', 'CA'], sameAs: ['https://www.facebook.com/junkjunkiesmarket'] }, { '@type': 'WebSite', name: 'Junk Junkies' }, faqLd(FAQ)] },
  },
  { path: '/haulers', title: 'Recommended haulers by state | Junk Junkies', desc: 'Find junk removal, post-construction cleanup and debris haulers by state or province across the USA and Canada. Featured Crew haulers at the top.', h1: 'Recommended haulers', body: `<p>Browse haulers by state or province and service, including post-construction cleanup, debris removal and move-outs.</p><p>${esc(DISCLAIMER)}</p>` },
  { path: '/dumpsters', title: 'Dumpster rental near you | Junk Junkies', desc: 'Compare roll-off dumpster rental companies by city and size across the USA and Canada. Request a quote in minutes.', h1: 'Dumpster rentals', body: `<p>Find a roll-off dumpster company near you, compare sizes and prices, and request a quote.</p>` },
  { path: '/pricing', title: 'Plans and pricing | Junk Junkies', desc: 'Flat monthly plans for haulers: Hauler $9.99, Pro $19.99, Crew $39.99. Dumpster rental companies get their own page for $99.99 a month. No cut of your jobs.', h1: 'Pick your plan', body: '<p>Hauler $9.99/mo, Pro $19.99/mo, Crew $39.99/mo. Dumpster partner page $99.99/mo. Flat monthly price, and we never take a cut of your jobs.</p>' },
  { path: '/for-haulers', title: 'Junk removal jobs for haulers | Keep what you win | Junk Junkies', desc: 'Bid on junk removal jobs near you for a flat monthly price. We never take a cut of your jobs. Free while we launch in the USA and Canada.', h1: 'Keep what you win', body: '<p>Bid on junk jobs near you. One flat price a month, never a cut of your jobs. Free while we launch.</p>' },
  { path: '/get-bids', title: 'Get your junk hauled. Free to post, haulers bid | Junk Junkies', desc: 'Post your junk for free. Local haulers bid and you pick the one you like. Serving the USA and Canada.', h1: 'Junk gone. Pick your price.', body: '<p>Post it free. Local haulers bid. You choose.</p>' },
  { path: '/terms', title: 'Terms of Service | Junk Junkies', desc: 'The terms for using Junk Junkies, the junk removal and dumpster rental marketplace for the USA and Canada.', h1: 'Terms of Service', body: `<p>${esc(DISCLAIMER)}</p>` },
  { path: '/privacy', title: 'Privacy Policy | Junk Junkies', desc: 'How Junk Junkies collects, uses and protects your information, including text and email alert consent.', h1: 'Privacy Policy', body: '<p>We do not sell your personal information. Text and email alerts are opt-in.</p>' },
  ...DUMP_OPTIONS.flatMap((d): Page[] => {
    const m = METROS.find((x) => x.id === d.metroId)
    if (!m) return []
    return [{
      path: `/dump-sites/${metroSlug(m)}`, title: `Free dump sites in ${m.city}: rules and locations | Junk Junkies`,
      desc: `Where ${m.city}, ${m.region} residents can drop off junk themselves, who can use it and what to bring. Rather not haul it? Post it and local haulers bid.`,
      h1: `Free dump sites in ${m.city}`,
      body: `<p>${esc(d.summary)}</p><ul>${d.sites.map((s) => `<li>${esc(s.name)}: ${esc(s.address)}</li>`).join('')}</ul><h2>Rules to know</h2><ul>${d.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul><h2>What we could not confirm</h2><ul>${d.unconfirmed.map((r) => `<li>${esc(r)}</li>`).join('')}</ul><p>Read on ${esc(d.checkedOn)} from official city pages. Check them before you go.</p>`,
    }]
  }),
  ...METROS.map((m): Page => {
    const name = `${m.city}, ${m.region}`
    return {
      path: `/junk-removal/${metroSlug(m)}`, title: `Junk removal in ${name}: post it, get bids | Junk Junkies`,
      desc: `Need junk, furniture or debris hauled in ${name}? Post photos, local haulers bid, and you pick the winner. Also dumpster rentals and cleanup crews for businesses.`,
      h1: `Junk removal in ${name}`,
      body: `<p>Post photos of what you need hauled, set the most you will pay, and local ${esc(m.city)} haulers bid it down, and you pick.</p><h2>Questions</h2>${faqHtml(FAQ.slice(0, 5))}<p>${cityLinks}</p>`,
      jsonLd: { '@context': 'https://schema.org', '@graph': [{ '@type': 'Service', name: `Junk removal bidding in ${name}`, serviceType: 'Junk removal marketplace', areaServed: { '@type': 'City', name: m.city }, provider: { '@type': 'Organization', name: 'Junk Junkies' } }, faqLd(FAQ.slice(0, 5))] },
    }
  }),
]

const set = (html: string, re: RegExp, to: string) => html.replace(re, to)
for (const p of pages) {
  const url = `${site}${p.path}`
  let h = tpl
  h = set(h, /<title>[^<]*<\/title>/, `<title>${esc(p.title)}</title>`)
  h = set(h, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(p.desc)}" />`)
  h = set(h, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(p.title)}" />`)
  h = set(h, /<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(p.desc)}" />`)
  h = set(h, /<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${esc(p.title)}" />`)
  h = set(h, /<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${esc(p.desc)}" />`)
  h = set(h, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url}" />`)
  h = set(h, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${url}" />`)
  if (p.jsonLd) h = h.replace('</head>', `<script type="application/ld+json" id="jj-jsonld">${JSON.stringify(p.jsonLd).replace(/</g, '\\u003c')}</script>\n</head>`)
  h = h.replace('<!--prerender-->', `<main class="wrap-in page"><h1>${esc(p.h1)}</h1>${p.body}</main>`)
  if (p.path !== '/') mkdirSync(`dist${p.path}`, { recursive: true })
  writeFileSync(p.path === '/' ? 'dist/index.html' : `dist${p.path}/index.html`, h)
}

if (site) {
  const urls = pages.map((p) => `  <url><loc>${site}${p.path}</loc></url>`).join('\n')
  writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`)
  writeFileSync('dist/robots.txt', `${readFileSync('public/robots.txt', 'utf8')}Sitemap: ${site}/sitemap.xml\n`)
}
console.log(`prerendered ${pages.length} pages${site ? ` for ${site}` : ' (no SITE_URL, so no sitemap)'}`)

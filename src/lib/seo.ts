import { useEffect } from 'react'

const SITE = 'Junk Junkies'

function setMeta(sel: string, attr: 'name' | 'property', key: string, value: string) {
  let el = document.head.querySelector<HTMLMetaElement>(sel)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', value)
}

/** Per-page title, description and social tags. Crawlers that run JavaScript and browser tabs see these. */
export function useSeo(title: string, description: string, opts: { noindex?: boolean; jsonLd?: unknown } = {}) {
  useEffect(() => {
    const full = title.includes(SITE) ? title : `${title} | ${SITE}`
    document.title = full
    setMeta('meta[name="description"]', 'name', 'description', description)
    setMeta('meta[property="og:title"]', 'property', 'og:title', full)
    setMeta('meta[property="og:description"]', 'property', 'og:description', description)
    setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', full)
    setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description)
    setMeta('meta[name="robots"]', 'name', 'robots', opts.noindex ? 'noindex,nofollow' : 'index,follow,max-image-preview:large')
    const url = location.origin + location.pathname
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!link) {
      link = document.createElement('link')
      link.rel = 'canonical'
      document.head.appendChild(link)
    }
    link.href = url
    setMeta('meta[property="og:url"]', 'property', 'og:url', url)
    let ld = document.getElementById('jj-jsonld')
    if (opts.jsonLd) {
      if (!ld) {
        ld = document.createElement('script')
        ld.id = 'jj-jsonld'
        ld.setAttribute('type', 'application/ld+json')
        document.head.appendChild(ld)
      }
      ld.textContent = JSON.stringify(opts.jsonLd)
    } else ld?.remove()
    // pages re-render every second; only touch the document when something here changed
  }, [title, description, opts.noindex, JSON.stringify(opts.jsonLd ?? null)])
}

import type { ServerDumpster, ServerLead } from './api'
import type { DumpsterPage, Lead } from './types'

const fmtPhone = (d: string) => (/^\d{10}$/.test(d) ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d)

/** The server stores money in cents; the pages show dollars. */
export const dumpFromServer = (r: ServerDumpster): DumpsterPage => ({
  id: r.id, company: r.company, tagline: r.tagline, about: r.about, phone: fmtPhone(r.phone), website: r.website, metros: r.metro_ids,
  sizes: r.sizes.map((s) => ({ yd: s.yards, price: s.price_cents / 100, days: s.rental_days, tons: s.included_tons })),
  delivery: r.delivery_cents / 100, extraDay: r.extra_day_cents / 100, published: r.published ?? true, discountOk: r.discount_ok, discountPct: r.discount_pct, photo: r.photo_url ?? undefined, gallery: r.gallery ?? [],
})

export const dumpToServer = (d: DumpsterPage) => ({
  company: d.company, tagline: d.tagline, about: d.about, phone: d.phone, website: d.website, metro_ids: d.metros,
  sizes: d.sizes.map((s) => ({ yards: s.yd, price_cents: Math.round(s.price * 100), rental_days: s.days, included_tons: s.tons })),
  delivery_cents: Math.round(d.delivery * 100), extra_day_cents: Math.round(d.extraDay * 100), published: d.published, discount_pct: d.discountPct ?? 0, photo_url: d.photo ?? null, gallery: d.gallery ?? [],
})

export const leadFromServer = (l: ServerLead, dumpsterId: string): Lead => ({
  id: l.id, dumpsterId, name: l.name, phone: l.phone ?? '', email: l.email ?? '', metroId: l.metro_id, size: l.yards ?? 0, start: l.needed_by ?? '', message: l.message ?? '', at: new Date(l.created_at).getTime(),
})

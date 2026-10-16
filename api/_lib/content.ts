/**
 * A basic filter for objectionable text on things people publish (job posts, bios, company pages, reviews, offer notes).
 * App stores ask for a way to filter objectionable material before it is posted (Apple App Review Guideline 1.2, Google Play UGC policy).
 * This is deliberately SHORT and only holds unambiguous terms, so real jobs are not refused by mistake. Reports and the 24-hour
 * review (npm run moderate) do the rest. The owner adds more words with BLOCKED_TERMS in the server .env (comma separated).
 */
import { ApiError } from './errors.js'

const DEFAULT_TERMS = [
  'porn', 'pornography', 'xxx', 'nudes', 'nude photos', 'sex for sale',
  'cocaine', 'heroin', 'fentanyl', 'methamphetamine', 'crack cocaine', 'guns for sale', 'firearms for sale', 'ammo for sale', 'human trafficking',
]

const squash = (s: string) => ` ${s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `

export const blockedTerms = (): string[] => [...DEFAULT_TERMS, ...(process.env.BLOCKED_TERMS ?? '').split(',')].map((t) => squash(t).trim()).filter((t) => t.length >= 3)

/** True when the text holds a blocked word or phrase (whole words only, so "Scunthorpe" or "assessment" are fine). */
export function hasBlockedTerm(text: string): boolean {
  const hay = squash(text)
  return blockedTerms().some((t) => hay.includes(` ${t} `))
}

const TEXT_KEYS = ['title', 'description', 'commercial_company', 'bio', 'fleet', 'tagline', 'about', 'company', 'review', 'note', 'message', 'name', 'services']

/** Refuse a request whose public text fields contain a blocked term. */
export function screenBody(b: Record<string, unknown> | null | undefined): void {
  if (!b || typeof b !== 'object') return
  for (const k of TEXT_KEYS) {
    const v = b[k]
    const texts = typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
    if (texts.some(hasBlockedTerm)) throw new ApiError(400, 'content_not_allowed', 'That text includes words that are not allowed on Junk Junkies. Please reword it.')
  }
}

import { ApiError, fromDbError } from './errors.js'

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    const v = await req.json()
    if (v && typeof v === 'object') return v as T
  } catch {
    /* fall through */
  }
  throw new ApiError(400, 'bad_json', 'Send a JSON body.')
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function idAt(req: Request, index: number): string {
  const id = new URL(req.url).pathname.split('/').filter(Boolean)[index]
  if (!id || !UUID.test(id)) throw new ApiError(400, 'bad_id', 'Invalid id.')
  return id
}

/** Text direction overrides and zero-width characters can make a name read backwards or look blank, so they are removed. */
export const plainText = (s: string) => s.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
export const str = (v: unknown, name: string, min: number, max: number) => {
  if (typeof v !== 'string') throw new ApiError(400, 'bad_input', `${name} is required.`)
  const t = plainText(v).trim()
  if (t.length < min || t.length > max) throw new ApiError(400, 'bad_input', `${name} must be ${min}-${max} characters.`)
  return t
}
export const int = (v: unknown, name: string, min: number, max: number) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new ApiError(400, 'bad_input', `${name} must be a whole number between ${min} and ${max}.`)
  return v
}

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (e) {
    const mapped = e instanceof ApiError ? e : fromDbError(e)
    if (mapped) return json({ error: mapped.code, message: mapped.message }, mapped.status)
    console.error('unhandled', e)
    return json({ error: 'server_error', message: 'Something went wrong.' }, 500)
  }
}

import { neon } from '@neondatabase/serverless'
import { ApiError } from './errors.js'

export interface Db {
  query<T = Record<string, any>>(text: string, params?: unknown[]): Promise<T[]>
}

let override: Db | null = null
/** Tests inject an in-process Postgres here. */
export const setDb = (d: Db | null) => {
  override = d
}

let cached: Db | null = null
export function getDb(): Db {
  if (override) return override
  if (cached) return cached
  const url = process.env.DATABASE_URL
  if (!url) throw new ApiError(503, 'database_not_configured', 'The database is not configured yet.')
  const sql = neon(url)
  cached = { query: async (text, params) => (await sql.query(text, params as unknown[])) as any[] }
  return cached
}

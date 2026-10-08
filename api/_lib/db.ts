import { ApiError } from './errors.js'

export interface Db {
  query<T = Record<string, any>>(text: string, params?: unknown[]): Promise<T[]>
}

let override: Db | null = null
/** Tests inject an in-process Postgres here. */
export const setDb = (d: Db | null) => {
  override = d
}

/**
 * Which driver talks to the database:
 *  - Neon (HTTP driver, built for Vercel functions) when the URL is a neon.tech address
 *  - plain Postgres over TCP ("pg") for everything else, e.g. your own server or DigitalOcean
 * Force one with DB_DRIVER=neon or DB_DRIVER=pg.
 */
export const driverFor = (url: string, forced = process.env.DB_DRIVER) => (forced === 'neon' || forced === 'pg' ? forced : /neon\.tech/i.test(url) ? 'neon' : 'pg')

let cached: Db | null = null
export function getDb(): Db {
  if (override) return override
  if (cached) return cached
  const url = process.env.DATABASE_URL
  if (!url) throw new ApiError(503, 'database_not_configured', 'The database is not configured yet.')
  if (driverFor(url) === 'neon') {
    let sql: Promise<{ query: (t: string, p?: unknown[]) => Promise<unknown> }> | null = null
    cached = {
      query: async (text, params) => {
        sql ??= import('@neondatabase/serverless').then((m) => m.neon(url) as never)
        return (await (await sql).query(text, params as unknown[])) as any[]
      },
    }
  } else {
    // one small pool per process. DATABASE_SSL=1 turns on TLS (managed databases need it); DATABASE_SSL_VERIFY=0 accepts a self-signed certificate
    let pool: Promise<import('pg').Pool> | null = null
    cached = {
      query: async (text, params) => {
        pool ??= import('pg').then(({ default: pg }) => {
          const ssl = process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY !== '0' } : undefined
          const p = new pg.Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? 10), ssl, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000 })
          p.on('error', () => {
            /* an idle connection dropped; the pool replaces it on next use */
          })
          return p
        })
        return (await (await pool).query(text, params as unknown[])).rows
      },
    }
  }
  return cached
}

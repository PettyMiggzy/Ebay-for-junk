import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import type { Db } from '../api/_lib/db.js'

export async function freshDb() {
  const pg = new PGlite()
  await pg.exec(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'))
  const db: Db = { query: async (t, p) => (await pg.query(t, p as unknown[])).rows as any[] }
  return { pg, db }
}
export const err = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return (e as Error).message
  }
  return 'NO_ERROR'
}

// Applies db/schema.sql to the database in DATABASE_URL. Safe to re-run on a new database.
// schema.sql is safe to re-run (create ... if not exists). Changes it cannot make by itself go in db/migrations (see db/migrate.mjs).
// Run: npm run db:apply
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { migrate } from '../db/migrate.mjs'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('Set DATABASE_URL first.')
  process.exit(1)
}
const ssl = process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY !== '0' } : undefined
const client = new pg.Client({ connectionString: url, ssl })
await client.connect()
try {
  const ran = await migrate(
    async (sql, wantRows) => { const r = await client.query(sql); return wantRows ? r.rows : [] },
    { schemaPath: fileURLToPath(new URL('../db/schema.sql', import.meta.url)), dir: fileURLToPath(new URL('../db/migrations', import.meta.url)) },
  )
  if (ran.length) console.log(`migrations run: ${ran.join(', ')}`)
  const { rows } = await client.query("select count(*)::int as n from information_schema.tables where table_schema = 'jj'")
  console.log(`schema applied: ${rows[0].n} tables in schema jj`)
} finally {
  await client.end()
}

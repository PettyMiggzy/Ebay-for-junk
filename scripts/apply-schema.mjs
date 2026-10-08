// Applies db/schema.sql to the database in DATABASE_URL. Safe to re-run on a new database.
// NOTE: the schema uses "create table if not exists", so it does not add new columns to tables that already exist.
// Changing an existing database needs a written migration. Run: npm run db:apply
import { readFileSync } from 'node:fs'
import pg from 'pg'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('Set DATABASE_URL first.')
  process.exit(1)
}
const ssl = process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY !== '0' } : undefined
const client = new pg.Client({ connectionString: url, ssl })
await client.connect()
try {
  await client.query(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'))
  const { rows } = await client.query("select count(*)::int as n from information_schema.tables where table_schema = 'jj'")
  console.log(`schema applied: ${rows[0].n} tables in schema jj`)
} finally {
  await client.end()
}

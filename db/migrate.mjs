// Runs db/schema.sql, then every file in db/migrations that has not run yet (in name order), each in its own transaction.
// Takes any "run this SQL" function, so the real server (pg) and the tests (PGlite) use the same code.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export async function migrate(exec, { schemaPath, dir }) {
  await exec(readFileSync(schemaPath, 'utf8'))
  await exec('create table if not exists jj.schema_migrations (name text primary key, applied_at timestamptz not null default now())')
  const done = new Set((await exec("select name from jj.schema_migrations", true)).map((r) => r.name))
  const ran = []
  for (const f of readdirSync(dir).filter((x) => /^\d{4}_[\w-]+\.sql$/.test(x)).sort()) {
    if (done.has(f)) continue
    // a failure rolls this file back and stops everything after it, so the database is never left half-changed
    await exec(`begin;\n${readFileSync(join(dir, f), 'utf8')}\ninsert into jj.schema_migrations (name) values ('${f}');\ncommit;`).catch(async (e) => {
      await exec('rollback').catch(() => {})
      throw new Error(`migration ${f} failed and was rolled back: ${e.message}`)
    })
    ran.push(f)
  }
  return ran
}

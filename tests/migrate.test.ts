/** The migration runner: runs each file once, in order, rolls a broken one back and stops, and is safe to run again. */
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
// @ts-expect-error plain JavaScript module shared with scripts/apply-schema.mjs
import { migrate } from '../db/migrate.mjs'

const schemaPath = new URL('../db/schema.sql', import.meta.url).pathname
const realDir = new URL('../db/migrations', import.meta.url).pathname
const exec = (pg: PGlite) => async (sql: string, rows?: boolean) => (rows ? (await pg.query<any>(sql)).rows : (await pg.exec(sql), []))

test('the real migrations run once on a new database and not again', async () => {
  const pg = new PGlite()
  const first: string[] = await migrate(exec(pg), { schemaPath, dir: realDir })
  assert.ok(first.includes('0001_baseline.sql'))
  assert.deepEqual(await migrate(exec(pg), { schemaPath, dir: realDir }), [], 'second run changes nothing')
  assert.equal((await pg.query<any>('select count(*)::int n from jj.schema_migrations')).rows[0].n, first.length)
})

test('migrations run in name order, a failing one is rolled back completely and blocks the ones after it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jj-mig-'))
  writeFileSync(join(dir, '0002_add_note.sql'), "alter table jj.accounts add column if not exists note text; update jj.metros set city = city;")
  writeFileSync(join(dir, '0003_broken.sql'), "alter table jj.accounts add column half_done text; select 1/0;")
  writeFileSync(join(dir, '0004_never.sql'), "alter table jj.accounts add column never_runs text;")
  writeFileSync(join(dir, 'notes.txt'), 'ignored')
  const pg = new PGlite()
  await assert.rejects(migrate(exec(pg), { schemaPath, dir }), /0003_broken\.sql failed and was rolled back/)
  const cols = (await pg.query<any>("select column_name from information_schema.columns where table_schema = 'jj' and table_name = 'accounts'")).rows.map((r) => r.column_name)
  assert.ok(cols.includes('note'), '0002 stays applied')
  assert.ok(!cols.includes('half_done'), 'the broken file left nothing behind')
  assert.ok(!cols.includes('never_runs'), 'files after the broken one did not run')
  assert.deepEqual((await pg.query<any>('select name from jj.schema_migrations order by name')).rows.map((r) => r.name), ['0002_add_note.sql'])
  writeFileSync(join(dir, '0003_broken.sql'), "alter table jj.accounts add column if not exists half_done text;")
  assert.deepEqual(await migrate(exec(pg), { schemaPath, dir }), ['0003_broken.sql', '0004_never.sql'], 'after the fix, only the missing ones run')
})

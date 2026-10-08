// Compiles /api the way Vercel does and loads every route with plain Node ESM (no tsx, no bundler).
// Catches the crashes that unit tests miss, e.g. relative imports missing ".js".  Run: npm run check:api
import { execSync } from 'node:child_process'
import { readdirSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const out = resolve('.tmp-api-check')
rmSync(out, { recursive: true, force: true })
try {
  execSync(`npx tsc -p tsconfig.api.json --noEmit false --outDir ${out} --declaration false`, { stdio: 'inherit' })
  const files = []
  const walk = (d) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? (f === '_lib' ? null : walk(join(d, f))) : f.endsWith('.js') && files.push(join(d, f))))
  walk(join(out, 'api'))
  let bad = 0
  for (const f of files) {
    try {
      const m = await import(pathToFileURL(f).href)
      if (!Object.keys(m).some((k) => /^(GET|POST|PUT|DELETE)$/.test(k))) throw new Error('no HTTP handler exported')
      console.log('ok  ', f.slice(out.length + 1))
    } catch (e) {
      bad++
      console.error('FAIL', f.slice(out.length + 1), String(e.message).split('\n')[0])
    }
  }
  if (bad) process.exitCode = 1
  else console.log(`all ${files.length} API routes load under strict Node ESM`)
} finally {
  rmSync(out, { recursive: true, force: true })
}

/** The dump-site pages tell people where to drive, so every entry must trace back to an official page. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { DUMP_OPTIONS } from '../src/lib/dumpOptions.js'

// read as text: data.ts uses browser-style imports that the server compiler does not take
const dataSrc = readFileSync(new URL('../src/lib/data.ts', import.meta.url), 'utf8')

test('every dump-site entry has a real city, an official https source, a read date, and says what is unconfirmed', () => {
  assert.ok(DUMP_OPTIONS.length >= 1)
  const seen = new Set<string>()
  for (const d of DUMP_OPTIONS) {
    assert.ok(dataSrc.includes(`{ id: '${d.metroId}', city:`), `unknown city ${d.metroId}`)
    assert.ok(!seen.has(d.metroId), 'one entry per city'); seen.add(d.metroId)
    assert.ok(d.source.length >= 1)
    for (const s of d.source) assert.match(s.url, /^https:\/\/[\w.-]+\.(gov|ca|us)\//, `source must be an official government page: ${s.url}`)
    assert.match(d.checkedOn, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(Date.now() - new Date(d.checkedOn).getTime() < 400 * 86400000, `${d.title} has not been re-read in over a year`)
    assert.ok(d.sites.length >= 1 && d.rules.length >= 1 && d.unconfirmed.length >= 1)
    // no hours or fees from memory: a dollar figure or clock time would need its own cited field
    for (const line of [...d.rules, d.summary]) assert.doesNotMatch(line, /\$\d|\b\d{1,2}\s?(a\.m\.|p\.m\.|am|pm)\b/i, `unsourced hours or fee in: ${line}`)
  }
})

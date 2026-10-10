/**
 * React treats whatever an effect function returns as its cleanup and calls it when the page changes. An effect written as
 * `useEffect(() => doSomething(), [...])` returns doSomething's result. If a browser or extension makes that a value instead of
 * nothing, the site crashes on the next page change ("O is not a function"). So every effect must use a block body.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) ? [join(dir, f)] : []))

test('no effect returns the result of a call; every useEffect and useLayoutEffect has a { block body }', () => {
  const bad: string[] = []
  for (const f of files(new URL('../src', import.meta.url).pathname)) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/use(Layout)?Effect\(\s*(async\s*)?\(\s*\)\s*=>\s*[^{\s]/.test(line)) bad.push(`${f.split('/src/')[1]}:${i + 1}: ${line.trim().slice(0, 90)}`)
    })
  }
  assert.deepEqual(bad, [], 'wrap these effects in { }')
})

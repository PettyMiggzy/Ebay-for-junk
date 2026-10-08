/**
 * Saves the sample (mock) data to /demo-data as JSON so it is never lost when demo mode is turned off
 * (set VITE_DEMO=0 in Vercel). Run: npm run demo:export
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { DUMPSTERS, FAKE_HAULERS, makeDemo, makeSeed } from '../src/lib/data'
import { DEMO_TICKER } from '../src/lib/demo'

const now = Date.UTC(2026, 9, 8, 12, 0, 0)
const demo = makeDemo(makeSeed(now), now)
mkdirSync('demo-data', { recursive: true })
const save = (name: string, v: unknown) => writeFileSync(`demo-data/${name}.json`, JSON.stringify(v, null, 2) + '\n')
save('listings', demo.listings)
save('leads', demo.leads)
save('haulers', FAKE_HAULERS)
save('dumpster-partners', DUMPSTERS)
save('ticker-lines', DEMO_TICKER)
console.log(`saved ${demo.listings.length} listings, ${FAKE_HAULERS.length} haulers, ${DUMPSTERS.length} dumpster partners to demo-data/`)

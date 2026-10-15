// Create the four monthly plans in the Square catalog if they are missing (safe to run again: it only adds what is missing).
//   docker compose exec app node scripts/square-setup.mjs
// Uses SQUARE_ACCESS_TOKEN and SQUARE_ENV from the server .env, so it works for the sandbox (practice) and production accounts.
const token = process.env.SQUARE_ACCESS_TOKEN
if (!token) { console.error('SQUARE_ACCESS_TOKEN is not set in .env'); process.exit(1) }
const base = process.env.SQUARE_ENV === 'sandbox' ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com'
const PLANS = [
  ['hauler', 'Junk Junkies Hauler plan', 'Junk Junkies Hauler monthly', 999],
  ['pro', 'Junk Junkies Pro plan', 'Junk Junkies Pro monthly', 1999],
  ['crew', 'Junk Junkies Crew plan', 'Junk Junkies Crew monthly', 3999],
  ['partner', 'Junk Junkies Dumpster partner plan', 'Junk Junkies Dumpster partner monthly', 9999],
]
const call = async (path, method, body) => {
  const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) { console.error('Square said no:', r.status, JSON.stringify(j.errors?.map((e) => e.code + ': ' + e.detail) ?? j)); process.exit(1) }
  return j
}
console.log(`Square ${process.env.SQUARE_ENV === 'sandbox' ? 'SANDBOX (practice)' : 'PRODUCTION (real)'}`)
const have = new Set()
let cursor
do {
  const r = await call(`/v2/catalog/list?types=SUBSCRIPTION_PLAN_VARIATION${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, 'GET')
  for (const o of r.objects ?? []) if (!o.is_deleted) have.add(o.subscription_plan_variation_data?.name)
  cursor = r.cursor
} while (cursor)
const objects = []
for (const [k, plan, variation, cents] of PLANS) {
  if (have.has(variation)) { console.log('already there:', variation); continue }
  objects.push({ type: 'SUBSCRIPTION_PLAN', id: `#plan_${k}`, subscription_plan_data: { name: plan, phases: [{ cadence: 'MONTHLY', ordinal: 0 }] } })
  objects.push({ type: 'SUBSCRIPTION_PLAN_VARIATION', id: `#var_${k}`, subscription_plan_variation_data: { name: variation, subscription_plan_id: `#plan_${k}`, phases: [{ cadence: 'MONTHLY', ordinal: 0, pricing: { type: 'STATIC', price_money: { amount: cents, currency: 'USD' } } }] } })
  console.log('creating:', variation, `$${(cents / 100).toFixed(2)}`)
}
if (objects.length) {
  await call('/v2/catalog/batch-upsert', 'POST', { idempotency_key: `jj-plans-${Date.now()}`, batches: [{ objects }] })
  console.log('done')
} else console.log('nothing to create')

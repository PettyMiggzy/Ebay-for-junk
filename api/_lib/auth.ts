import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose'
import type { Db } from './db.js'
import { ApiError, fromDbError } from './errors.js'
import { readCookie, sameSite, sessionAccount } from './localauth.js'

/**
 * Provider-agnostic sign-in check. Works with any login provider that issues signed JWTs and publishes a JWKS
 * (Neon Auth, Clerk, Auth0, Supabase, Cognito, ...). Set in Vercel:
 *   AUTH_JWKS_URL   the provider's public keys URL (required)
 *   AUTH_ISSUER     the exact `iss` value to require (strongly recommended)
 *   AUTH_AUDIENCE   the exact `aud` value to require (recommended)
 * The token must carry `sub` and `email` (use the ID token, or add the email claim to the access token).
 *
 * The x-test-account header is honoured ONLY when JJ_TEST=1 (the test suite). Never set it in production.
 */
let jwksOverride: JWTVerifyGetKey | null = null
/** Tests inject a local key set here. */
export const setJwks = (k: JWTVerifyGetKey | null) => {
  jwksOverride = k
}
let remote: JWTVerifyGetKey | null = null

function keys(): JWTVerifyGetKey {
  if (jwksOverride) return jwksOverride
  const url = process.env.AUTH_JWKS_URL
  if (!url) throw new ApiError(501, 'auth_not_configured', 'Sign-in is not enabled yet.')
  return (remote ??= createRemoteJWKSet(new URL(url)))
}

export async function verifyToken(token: string): Promise<JWTPayload> {
  const k = keys()
  try {
    const { payload } = await jwtVerify(token, k, {
      issuer: process.env.AUTH_ISSUER || undefined,
      audience: process.env.AUTH_AUDIENCE || undefined,
      algorithms: ['RS256', 'RS384', 'RS512', 'PS256', 'ES256', 'ES384', 'EdDSA'], // never HS256 or none
      clockTolerance: 5,
    })
    return payload
  } catch {
    throw new ApiError(401, 'invalid_token', 'Your sign-in has expired or is not valid. Please sign in again.')
  }
}

export async function requireAccount(req: Request, db: Db): Promise<string> {
  if (process.env.JJ_TEST === '1') {
    const id = req.headers.get('x-test-account')
    if (id) return id
  }
  const bearer = req.headers.get('authorization')
  if (!bearer) {
    // built-in sign-in: a session cookie, accepted only for requests that come from this site
    if (!readCookie(req)) throw new ApiError(401, 'unauthorized', 'Sign in to continue.')
    if (!sameSite(req, !['GET', 'HEAD', 'OPTIONS'].includes(req.method))) throw new ApiError(403, 'cross_site', 'That request came from another site, so it was blocked.')
    const id = await sessionAccount(db, req)
    if (id) return id
    throw new ApiError(401, 'unauthorized', 'Sign in to continue.')
  }
  if (!bearer.startsWith('Bearer ')) throw new ApiError(401, 'unauthorized', 'Sign in to continue.')
  const token = bearer.slice(7).trim()
  if (!token || token.length > 4096) throw new ApiError(401, 'invalid_token', 'Your sign-in is not valid.')
  const p = await verifyToken(token)
  const email = typeof p.email === 'string' ? p.email : ''
  if (!p.sub || !email) throw new ApiError(401, 'invalid_token', 'Your sign-in is missing an email address.')
  let rows: { id: string }[]
  try {
    rows = await db.query<{ id: string }>('select id from jj.upsert_account($1,$2,$3,$4)', [
    p.sub,
    email,
    typeof p.name === 'string' ? p.name : '',
    p.email_verified !== false, // only an explicit "false" blocks linking by email
    ])
  } catch (e) {
    throw fromDbError(e) ?? e
  }
  return rows[0].id
}

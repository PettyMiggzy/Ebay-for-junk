import type { Db } from './db.js'
import { ApiError } from './errors.js'

/**
 * Authentication is intentionally closed until an auth provider is chosen
 * (Neon Auth, Clerk, Auth.js...). Once chosen, verify the bearer token here, then
 * upsert the account by auth_id and return its id.
 *
 * The x-test-account header is honoured ONLY when JJ_TEST=1 (the test suite). Never set it in production.
 */
export async function requireAccount(req: Request, db: Db): Promise<string> {
  if (process.env.JJ_TEST === '1') {
    const id = req.headers.get('x-test-account')
    if (id) return id
  }
  const bearer = req.headers.get('authorization')
  if (!bearer?.startsWith('Bearer ')) throw new ApiError(401, 'unauthorized', 'Sign in to continue.')
  void db
  throw new ApiError(501, 'auth_not_configured', 'Sign-in is not enabled yet.')
}

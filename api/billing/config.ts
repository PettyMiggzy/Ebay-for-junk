import { handle, json } from '../_lib/http.js'
import { squarePublicConfig } from '../_lib/square.js'

/** GET: the public values the browser card form needs (Square application id and location id). */
export const GET = (_req: Request) => handle(async () => json(squarePublicConfig()))

import { requireAccount } from './_lib/auth.js'
import { getDb } from './_lib/db.js'
import { ApiError } from './_lib/errors.js'
import { handle, json } from './_lib/http.js'
import { requireVerified } from './_lib/localauth.js'
import { MAX_PHOTO_BYTES, savePhoto } from './_lib/uploads.js'

/** POST the raw image bytes (JPG, PNG or WebP, 1 MB at most): save a photo and get back its address. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    await requireVerified(db, me)   // an unconfirmed account cannot fill the disk
    if (Number(req.headers.get('content-length') ?? 0) > MAX_PHOTO_BYTES + 1024) throw new ApiError(413, 'photo_too_big', 'That photo is too large. Try a smaller one.')
    const bytes = new Uint8Array(await req.arrayBuffer())
    return json({ url: await savePhoto(db, me, bytes) }, 201)
  })

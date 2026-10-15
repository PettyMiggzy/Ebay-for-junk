import { randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Db } from './db.js'
import { ApiError } from './errors.js'

export const MAX_PHOTO_BYTES = 1_000_000
export const MAX_PHOTOS_PER_DAY = 40

/** What the bytes really are, from the file's first bytes. The sender's claimed type is never trusted. */
export function sniffImage(b: Uint8Array): 'jpg' | 'png' | 'webp' | null {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png'
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'webp'
  return null
}

/** Save one photo to disk and return the address to store on the job. Needs UPLOAD_DIR to be set (the self-hosted server sets it). */
export async function savePhoto(db: Db, accountId: string, bytes: Uint8Array, dir = process.env.UPLOAD_DIR): Promise<string> {
  if (!dir) throw new ApiError(501, 'uploads_not_enabled', 'Photo upload is not set up on this server.')
  if (!bytes.length) throw new ApiError(400, 'bad_photo', 'No photo was sent.')
  if (bytes.length > MAX_PHOTO_BYTES) throw new ApiError(413, 'photo_too_big', 'That photo is too large. Try a smaller one.')
  const ext = sniffImage(bytes)
  if (!ext) throw new ApiError(400, 'bad_photo', 'Only JPG, PNG or WebP photos can be uploaded.')
  const name = `${randomBytes(16).toString('hex')}.${ext}`
  // the place is reserved (and the daily cap enforced) in one locked step before anything is written, so parallel uploads cannot get past the cap
  const ok = (await db.query<{ ok: boolean }>('select jj.reserve_upload($1,$2,$3,$4) as ok', [accountId, name, bytes.length, MAX_PHOTOS_PER_DAY]))[0].ok
  if (!ok) throw new ApiError(429, 'too_many_photos', 'You have uploaded a lot of photos today. Try again tomorrow.')
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, name), bytes, { flag: 'wx' })
  } catch (e) {
    await db.query('delete from jj.uploads where name = $1', [name])
    throw e
  }
  return `/uploads/${name}`
}

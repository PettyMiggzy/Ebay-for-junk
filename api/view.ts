import { requireAccount } from './_lib/auth.js'
import { getDb } from './_lib/db.js'
import { ApiError } from './_lib/errors.js'
import { handle, json } from './_lib/http.js'
import { getMe } from './_lib/service.js'
import { clientView } from './_lib/view.js'

/** GET: the open jobs for everyone, plus (when signed in) this person's own jobs and profile. One call keeps the website in step with the server. */
export const GET = (req: Request) =>
  handle(async () => {
    const db = getDb()
    let id: string | null = null
    try {
      id = await requireAccount(req, db)
    } catch (e) {
      // not signed in is fine here; a bad cross-site request is not
      if (!(e instanceof ApiError) || e.status === 403) throw e
    }
    const want = new URL(req.url).searchParams.get('job')   // the job page the person has open, so a link to an older job still works when the open list is long
    const view = await clientView(db, id, want && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(want) ? want : null)
    return json({ signedIn: id !== null, me: id ? await getMe(db, id) : null, ...view })
  })

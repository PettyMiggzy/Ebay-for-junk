/**
 * Client for the Junk Junkies server (the /api routes). The site only talks to it when built with VITE_REMOTE=1.
 * Without that it keeps running on the local demo data, so the preview and the ad video are not affected.
 */
export const REMOTE = import.meta.env?.VITE_REMOTE === '1'

export type ServerAccount = { id: string; email: string; name: string; role: string }

export class ApiFail extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message)
  }
}

/** Call the server. Sends the sign-in cookie, and turns the server's error JSON into an ApiFail with its plain-English message. */
async function call<T>(path: string, method: 'GET' | 'POST', payload?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: payload === undefined ? undefined : { 'content-type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    })
  } catch {
    throw new ApiFail(0, 'offline', 'Could not reach the server. Check your connection and try again.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiFail(res.status, typeof data?.error === 'string' ? data.error : 'error', data?.message ?? 'Something went wrong. Try again.')
  return data as T
}

export const auth = {
  status: () => call<{ enabled: boolean; signedIn: boolean }>('/auth/status', 'GET'),
  login: (email: string, password: string) => call<{ account: ServerAccount }>('/auth/login', 'POST', { email, password }),
  signup: (b: { email: string; password: string; name: string; role: 'customer' | 'hauler' | 'commercial'; alerts: boolean; terms_version: string }) =>
    call<{ account: ServerAccount }>('/auth/signup', 'POST', { ...b, terms: true }),
  logout: () => call<{ ok: boolean }>('/auth/logout', 'POST', {}),
}

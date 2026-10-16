import { Capacitor } from '@capacitor/core'
import type { NotificationActionPerformedListener } from '@capacitor-firebase/messaging'
import { REMOTE } from './api'
import { IS_NATIVE_APP } from './launch'

/**
 * Phone notifications for the Android and iPhone apps (Firebase Cloud Messaging through Capacitor).
 * Nothing here runs in a normal browser. The person must say yes in the phone's own permission box.
 */
const api = async (method: 'POST' | 'DELETE', body: unknown) => {
  const res = await fetch('/api/me/push', { method, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error('Could not turn notifications on. Try again.')
}
/**
 * The plugin object Capacitor hands out answers EVERY property, including `then`, so returning it from an async function (or awaiting it)
 * makes JavaScript call plugin.then() as if it were a native method, and the promise never settles. That would freeze sign-out and the
 * notification card inside the phone apps. So only a plain wrapper with named methods leaves this function.
 */
const plugin = async () => {
  const fm = (await import('@capacitor-firebase/messaging')).FirebaseMessaging
  return {
    checkPermissions: () => fm.checkPermissions(),
    requestPermissions: () => fm.requestPermissions(),
    getToken: () => fm.getToken(),
    deleteToken: () => fm.deleteToken(),
    addListener: (event: 'notificationActionPerformed', cb: NotificationActionPerformedListener) => fm.addListener(event, cb),
  }
}

/** Never wait longer than this for the phone's notification system: signing out must always work. */
export const withLimit = <T,>(p: Promise<T>, ms = 4000): Promise<T> => new Promise<T>((resolve, reject) => { const t = setTimeout(() => reject(new Error('timed out')), ms); p.then((v) => { clearTimeout(t); resolve(v) }, (e) => { clearTimeout(t); reject(e) }) })

export const pushAvailable = () => IS_NATIVE_APP && REMOTE

export async function pushStatus(): Promise<'on' | 'off' | 'denied'> {
  if (!pushAvailable()) return 'off'
  const { receive } = await withLimit((await plugin()).checkPermissions())
  return receive === 'granted' ? 'on' : receive === 'denied' ? 'denied' : 'off'
}

/** Ask the phone for permission, then tell the server which phone to notify. */
export async function enablePush(): Promise<'on' | 'denied'> {
  const fm = await plugin()
  const { receive } = await fm.requestPermissions()
  if (receive !== 'granted') return 'denied'
  const { token } = await fm.getToken()
  await api('POST', { token, platform: Capacitor.getPlatform() === 'ios' ? 'ios' : 'android' })
  return 'on'
}

export async function disablePush(): Promise<void> {
  const fm = await plugin()
  let token: string | undefined
  try { token = (await fm.getToken()).token } catch { /* no token to remove */ }
  await api('DELETE', token ? { token } : {})
  try { await fm.deleteToken() } catch { /* already gone */ }
}

/** Keep the server's copy of this phone fresh when the app opens, if the person already said yes. */
export async function refreshPush(): Promise<void> {
  if (!pushAvailable() || (await pushStatus()) !== 'on') return
  const fm = await plugin()
  const { token } = await fm.getToken()
  await api('POST', { token, platform: Capacitor.getPlatform() === 'ios' ? 'ios' : 'android' })
}

/** Tapping a notification opens the page it names (only paths on our own site). Returns a function that stops listening. */
export async function listenForTaps(go: (path: string) => void): Promise<() => void> {
  if (!pushAvailable()) return () => undefined
  const fm = await plugin()
  const h = await fm.addListener('notificationActionPerformed', (e) => {
    const url = (e.notification?.data as { url?: unknown } | undefined)?.url
    if (typeof url === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(url)) go(url)
  })
  return () => { void h.remove() }
}

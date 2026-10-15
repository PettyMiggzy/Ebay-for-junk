import { useSyncExternalStore } from 'react'

export const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US')
export const uid = () => Math.random().toString(36).slice(2, 10)
const p2 = (x: number) => String(x).padStart(2, '0')

export function dur(ms: number) {
  if (ms <= 0) return '00:00:00'
  const s = Math.floor(ms / 1000)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d > 0 ? `${d}d ${p2(h)}h ${p2(m)}m` : `${p2(h)}:${p2(m)}:${p2(s % 60)}`
}

export function ago(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

export function miles(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 3958.8
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(bLat - aLat)
  const dLng = rad(bLng - aLng)
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}

let nowVal = Date.now()
const subs = new Set<() => void>()
let timer: number | undefined
function subscribe(cb: () => void) {
  subs.add(cb)
  nowVal = Date.now()
  if (timer === undefined) {
    timer = window.setInterval(() => {
      nowVal = Date.now()
      subs.forEach((f) => f())
    }, 1000)
  }
  return () => {
    subs.delete(cb)
    if (!subs.size && timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }
}
export function useNow() {
  return useSyncExternalStore(subscribe, () => nowVal)
}

/** Neighbourhood and city, without saying the city twice (connected mode has no neighbourhood, so area is the city). */
export const placeName = (l: { area: string; city: string }, sep = ' ') => (l.area && l.area !== l.city ? `${l.area}${sep}${l.city}` : l.city)

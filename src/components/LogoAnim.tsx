import { useEffect, useRef, useState } from 'react'

// The <video> is built from an HTML string on purpose: React sets `muted` as a property after the element
// exists, and iPhones only autoplay when the muted attribute is present in the markup from the start.
const VIDEO = `<video class="logo-anim" autoplay muted playsinline webkit-playsinline preload="auto" poster="/img/logo-anim-poster.jpg" aria-label="Junk Junkies animated logo"><source src="/video/logo-anim.mp4" type="video/mp4"><source src="/video/logo-anim.webm" type="video/webm"></video>`

export default function LogoAnim() {
  const box = useRef<HTMLDivElement>(null)
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const [fallback, setFallback] = useState(false)

  useEffect(() => {
    const v = box.current?.querySelector('video')
    if (!v || reduce) return
    let alive = true
    const fail = () => alive && setFallback(true)
    v.muted = true
    v.play()?.catch(fail)
    // an error on the FIRST source is normal (the browser then tries the next one); only the last one failing, or a decode error, counts
    v.addEventListener('error', fail)
    const last = v.querySelector('source:last-of-type')
    last?.addEventListener('error', fail)
    // some browsers accept play() but never start it (low power mode, data saver): use the animated image
    const t = setTimeout(() => {
      if (alive && v.paused && !v.ended && v.currentTime === 0) fail()
    }, 2000)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [reduce])

  if (reduce) return <img className="logo-anim" src="/img/logo-anim-poster.jpg" alt="Junk Junkies" width={960} height={640} />
  if (fallback) return <img className="logo-anim" src="/img/logo-anim.webp" alt="Junk Junkies animated logo" width={640} height={427} />
  return <div ref={box} dangerouslySetInnerHTML={{ __html: VIDEO }} />
}

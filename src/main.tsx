import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import { AppProvider } from './lib/store'
import './styles.css'
import { REMOTE } from './lib/api'
import { BILLING_OPEN, LAUNCH_FREE, SUBS_START, setLaunch } from './lib/launch'
import { setContactEmail } from './lib/legal'

const sameLaunch = (c: any) => c.launchFree === LAUNCH_FREE && (c.subscriptionsStart ?? '') === SUBS_START && (c.billingOpen === true) === BILLING_OPEN
const useConfig = (c: any) => { setContactEmail(c.contactEmail); setLaunch(c.launchFree === true, c.subscriptionsStart ?? null, c.billingOpen === true, c.billingProvider === 'stripe' ? 'stripe' : 'square') }

async function start() {
  if (REMOTE) {
    const asking = fetch('/api/config').then(async (r) => { const c = await r.json(); if (!r.ok || typeof c?.launchFree !== 'boolean') throw new Error('bad config'); return c })   // an error page or empty answer is not the setting
    try {
      useConfig(await Promise.race([asking, new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 1500))]))
    } catch {
      // The server was slow to answer: show the site at once with the build-time setting, but keep waiting for the real answer.
      // If it differs (for example bidding is free right now), reload once so no screen says "subscribe to bid" for the whole visit.
      asking.then((c) => {
        setContactEmail(c.contactEmail)
        if (sameLaunch(c)) return
        let again = false
        try { again = Date.now() - Number(sessionStorage.getItem('jj_cfg_reload') ?? 0) < 60_000; sessionStorage.setItem('jj_cfg_reload', String(Date.now())) } catch { /* storage blocked */ }
        useConfig(c)
        if (!again) window.location.reload()
      }).catch(() => undefined)
    }
  }
  render()
}

const render = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AppProvider>
          <App />
        </AppProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)

void start()

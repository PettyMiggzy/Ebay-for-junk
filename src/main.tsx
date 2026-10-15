import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import { AppProvider } from './lib/store'
import './styles.css'
import { REMOTE } from './lib/api'
import { setLaunch } from './lib/launch'

async function start() {
  if (REMOTE) {
    try {
      const c = await Promise.race([fetch('/api/config').then((r) => r.json()), new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 4000))])
      setLaunch(c.launchFree === true, c.subscriptionsStart ?? null, c.billingOpen === true, c.billingProvider === 'stripe' ? 'stripe' : 'square')
    } catch {
      /* the server did not answer in time: keep the build-time setting */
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

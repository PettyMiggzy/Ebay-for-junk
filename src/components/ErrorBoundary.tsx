import { Component, type ErrorInfo, type ReactNode } from 'react'
import { REMOTE } from '../lib/api'

/**
 * Catches a crash in any page so the visitor never sees a blank black screen. Shows a way out, and (connected mode) tells
 * the server what happened. `resetKey` changes on every navigation, so moving to another page tries again.
 */
export default class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null })
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
    if (!REMOTE) return
    try {
      fetch('/api/client-error', {
        method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: error.message, stack: `${error.stack ?? ''}\n${info.componentStack ?? ''}`, path: location.pathname }),
      }).catch(() => {})
    } catch { /* reporting must never cause a second crash */ }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="card empty stack" role="alert" style={{ margin: '2rem auto', maxWidth: 520, textAlign: 'center' }}>
        <h1 className="stencil title">Something went wrong</h1>
        <p className="dim">That page hit a problem. It is not you. Try again, or head back to the jobs.</p>
        <p className="dim xs">Details for support: {this.state.error.message.slice(0, 160)}</p>
        <div className="row gap wrap" style={{ justifyContent: 'center' }}>
          <a className="btn lg" href="/jobs">Back to jobs</a>
          <button className="btn ghost lg" onClick={() => location.reload()}>Reload this page</button>
        </div>
      </div>
    )
  }
}

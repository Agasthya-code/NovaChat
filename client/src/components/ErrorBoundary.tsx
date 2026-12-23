import { Component, type ReactNode } from 'react'
import { reportError } from '../lib/reportError'

/** Without this, a mistake while drawing the page would leave it completely empty. */
export class ErrorBoundary extends Component<{ place: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  componentDidCatch(error: unknown) { reportError(error, this.props.place) }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="auth-loading">
        <p role="alert">Something in NovaChat broke. The error was reported without any of your messages.</p>
        <button className="primary-button" onClick={() => window.location.reload()}>Reload</button>
      </main>
    )
  }
}

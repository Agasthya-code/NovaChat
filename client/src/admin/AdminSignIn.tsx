import { useState, type FormEvent } from 'react'
import { Lock } from 'lucide-react'
import { TEAM } from '../lib/brand'
import { useServerWaking } from '../hooks/useServerWaking'
import { api, errorText } from '../services/api'
import type { AuthResponse } from '../services/types'
import type { AdminSession } from './AdminApp'

export function AdminSignIn({ onSignedIn }: { onSignedIn: (session: AdminSession) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const waking = useServerWaking()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const { token, user } = await api<AuthResponse>('/auth/login', undefined, { method: 'POST', body: JSON.stringify({ email, password }) })
      // The server answers this only for the owner.
      const { adminToken } = await api<{ adminToken: string }>('/admin/unlock', token, { method: 'POST', body: JSON.stringify({ password }) })
      onSignedIn({ token, adminToken, username: user.username })
    } catch (problem) {
      setError(errorText(problem, 'Unable to sign in.'))
      setBusy(false)
    }
  }

  return (
    <main className="auth-screen">
      <div className="auth-glow" />
      <section className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark"><Lock size={16} /></span>
          <span className="brand-name">{TEAM}</span>
        </div>
        <h1>Owner sign-in.</h1>
        <p>Only the owner of NovaChat can open this. It locks after 30 minutes, or when you refresh or close the page.</p>
        <form className="auth-form" onSubmit={submit}>
          <label htmlFor="admin-email">Email</label>
          <input id="admin-email" type="email" autoComplete="username" autoFocus value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} />
          <label htmlFor="admin-password">Password</label>
          <input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required maxLength={72} />
          {waking && <div className="auth-waking" role="status">The NovaChat server is waking up. This can take about a minute.</div>}
          {error && <div className="auth-error" role="alert">{error}</div>}
          <button className="primary-button auth-submit" disabled={busy}>{busy ? 'Checking…' : 'Sign in'}</button>
        </form>
      </section>
    </main>
  )
}

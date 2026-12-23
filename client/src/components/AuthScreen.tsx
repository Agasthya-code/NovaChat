import { useState, type FormEvent } from 'react'
import { Check, ChevronRight, Eye, EyeOff, Sparkles } from 'lucide-react'
import { api } from '../services/api'
import type { AuthResponse, SiteSettings } from '../services/types'
import { Modal } from './Modal'
import { PrivacyNote } from './PrivacyNote'
import { useServerWaking } from '../hooks/useServerWaking'

type Mode = 'login' | 'register'
type LoginStep = 'email' | 'password'

export function AuthScreen({ site, onAuthenticated }: { site: SiteSettings; onAuthenticated: (data: AuthResponse) => void }) {
  const [mode, setMode] = useState<Mode>('login')
  const [step, setStep] = useState<LoginStep>('email')
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)
  const waking = useServerWaking()

  const registering = mode === 'register'
  const askingEmail = !registering && step === 'email'
  const askingPassword = !registering && step === 'password'

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    // The email step does not ask the server whether the account exists:
    // answering that would let anyone check who uses NovaChat.
    if (askingEmail) {
      setEmail(email.trim())
      setStep('password')
      return
    }
    if (registering) {
      if (password !== confirmPassword) return setError('Passwords do not match.')
      if (password.length < 8) return setError('Password must be at least 8 characters.')
    }
    setBusy(true)
    try {
      const body = registering ? { name, username, email, password } : { email, password }
      onAuthenticated(await api<AuthResponse>(`/auth/${mode}`, undefined, { method: 'POST', body: JSON.stringify(body) }))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to sign in.')
    } finally {
      setBusy(false)
    }
  }

  const clearPasswords = () => { setPassword(''); setConfirmPassword(''); setShowPassword(false); setError('') }
  const changeEmail = () => { setStep('email'); clearPasswords() }
  const switchMode = () => { setMode(registering ? 'login' : 'register'); setStep('email'); clearPasswords() }

  const heading = registering ? 'Find your people.' : askingPassword ? 'Enter your password.' : 'Welcome back.'
  const intro = registering ? 'Create your private NovaChat account.' : askingPassword ? 'You are signing in as' : 'Enter your email to continue.'
  const buttonText = busy ? 'Please wait…' : registering ? 'Create account' : askingPassword ? 'Sign in' : 'Next'

  return (
    <main className="auth-screen">
      <div className="auth-glow" />
      <section className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark"><Sparkles size={18} fill="currentColor" /></span>
          <span className="brand-name">nova<span>chat</span></span>
        </div>
        <h1>{heading}</h1>
        <p>{intro}</p>

        <form onSubmit={submit} className="auth-form">
          {askingPassword && (
            <div className="auth-account">
              <span title={email}>{email}</span>
              <button type="button" onClick={changeEmail}>Change</button>
              {/* Hidden, but lets password managers match the password to this account. */}
              <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
            </div>
          )}

          {registering && <>
            <label htmlFor="register-name">Full name</label>
            <input id="register-name" autoComplete="name" autoFocus value={name} onChange={event => setName(event.target.value)} required minLength={2} maxLength={60} placeholder="Alex Rivera" />
            <label htmlFor="register-username">Username</label>
            <input id="register-username" autoComplete="nickname" autoCapitalize="none" spellCheck={false} value={username} onChange={event => setUsername(event.target.value.toLowerCase())} required minLength={3} maxLength={24} pattern="[a-zA-Z0-9_]+" title="Letters, numbers and underscores only" placeholder="alexrivera" />
            <span className="auth-field-hint">3–24 letters, numbers, or underscores</span>
          </>}

          {(askingEmail || registering) && <>
            <label htmlFor="auth-email">Email</label>
            <input id="auth-email" key={mode} type="email" autoComplete="username" autoFocus={askingEmail} value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} placeholder="you@example.com" />
          </>}

          {(askingPassword || registering) && <>
            <label htmlFor="auth-password">Password</label>
            <div className="password-field">
              <input id="auth-password" key={mode} type={showPassword ? 'text' : 'password'} autoComplete={registering ? 'new-password' : 'current-password'} autoFocus={askingPassword} value={password} onChange={event => setPassword(event.target.value)} required minLength={registering ? 8 : 1} maxLength={72} />
              <button type="button" className="icon-button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </>}

          {registering && <>
            <span className="auth-field-hint">At least 8 characters</span>
            <label htmlFor="auth-confirm">Confirm password</label>
            <input id="auth-confirm" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} required maxLength={72} />
          </>}

          {waking && <div className="auth-waking" role="status">The NovaChat server is waking up. This can take about a minute.</div>}
          {site.paused && <div className="auth-waking" role="status">NovaChat is paused for the moment. Please come back later.</div>}
          {registering && !site.signupsOpen && <div className="auth-waking" role="status">New accounts are closed at the moment.</div>}
          {error && <div className="auth-error" role="alert">{error}</div>}
          <button className="primary-button auth-submit" type="submit" disabled={busy || (registering && !site.signupsOpen)}>{buttonText} <ChevronRight size={16} /></button>
        </form>

        <div className="auth-switch">
          {registering ? 'Already have an account?' : 'New to NovaChat?'}{' '}
          <button type="button" onClick={switchMode}>{registering ? 'Sign in' : 'Create an account'}</button>
        </div>
        <div className="auth-privacy"><Check size={14} /> Open to everyone. Your chats stay between two people.</div>
        <div className="auth-switch"><button type="button" onClick={() => setPrivacyOpen(true)}>What NovaChat stores about you</button></div>
      </section>
      {privacyOpen && <Modal title="Privacy" className="wide" onClose={() => setPrivacyOpen(false)}><PrivacyNote /></Modal>}
    </main>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { Info, Sparkles, X } from 'lucide-react'
import { AuthScreen } from './components/AuthScreen'
import { ChatApp } from './components/ChatApp'
import { useTheme } from './lib/theme'
import { api, isInvalidSession } from './services/api'
import type { AuthResponse, User } from './services/types'
import './App.css'

const TOKEN_KEY = 'novachat-token'

/** Decides which screen to show: sign-in, connecting, or the chats. */
function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) ?? '')
  const [user, setUser] = useState<User | null>(null)
  const [unreachable, setUnreachable] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [toast, setToast] = useState('')
  const { theme, toggleTheme } = useTheme()

  useEffect(() => { if (!toast) return; const id = window.setTimeout(() => setToast(''), 5000); return () => window.clearTimeout(id) }, [toast])

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    setToken('')
    setUser(null)
    setUnreachable(false)
    setAttempt(0)
  }, [])

  const onInvalidSession = useCallback(() => {
    logout()
    setToast('Your session has expired. Please sign in again.')
  }, [logout])

  const onAuthenticated = (data: AuthResponse) => {
    localStorage.setItem(TOKEN_KEY, data.token)
    setToken(data.token)
    setUser(data.user)
  }

  // After a page refresh there is a saved token but no user yet, so ask the server who this is.
  // Only a 401 answer signs the person out. Any other problem is retried, waiting longer each time.
  const needsUser = Boolean(token) && !user
  useEffect(() => {
    if (!needsUser) return
    let cancelled = false
    let timer: number | undefined
    api<{ user: User }>('/auth/me', token).then(result => {
      if (!cancelled) { setUser(result.user); setUnreachable(false) }
    }).catch(reason => {
      if (cancelled) return
      if (isInvalidSession(reason)) return onInvalidSession()
      setUnreachable(true)
      timer = window.setTimeout(() => setAttempt(value => value + 1), Math.min(30_000, 2000 * 2 ** attempt))
    })
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [needsUser, token, attempt, onInvalidSession])

  return <>
    {!token ? <AuthScreen onAuthenticated={onAuthenticated} />
      : user ? <ChatApp key={user.id} token={token} user={user} theme={theme} toggleTheme={toggleTheme} notify={setToast} onLogout={logout} onInvalidSession={onInvalidSession} />
        : <main className="auth-loading">
          <span className="brand-mark"><Sparkles size={18} fill="currentColor" /></span>
          {unreachable ? <>
            <p role="status">Cannot reach NovaChat. You are still signed in, and we keep trying.</p>
            <div className="auth-loading-actions">
              <button className="primary-button" onClick={() => setAttempt(value => value + 1)}>Try now</button>
              <button className="load-older" onClick={logout}>Log out</button>
            </div>
          </> : <span>Connecting to NovaChat…</span>}
        </main>}
    {toast && <div className="toast" role="status"><span className="toast-icon"><Info size={14} /></span>{toast}<button onClick={() => setToast('')} aria-label="Dismiss notification"><X size={15} /></button></div>}
  </>
}

export default App

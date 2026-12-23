import { useCallback, useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Announcement } from './components/Announcement'
import { AuthScreen } from './components/AuthScreen'
import { ChatApp } from './components/ChatApp'
import { Toast } from './components/Toast'
import { useSite } from './hooks/useSite'
import { useTheme } from './lib/theme'
import { api, isInvalidSession } from './services/api'
import type { AuthResponse, User } from './services/types'
import './App.css'

const TOKEN_KEY = 'novachat-token'

/** Decides which screen to show: sign-in, connecting, paused, or the chats. */
function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) ?? '')
  const [user, setUser] = useState<User | null>(null)
  const [unreachable, setUnreachable] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [toast, setToast] = useState('')
  const { theme, toggleTheme } = useTheme()
  const { site, setSite } = useSite()

  useEffect(() => { if (!toast) return; const id = window.setTimeout(() => setToast(''), 5000); return () => window.clearTimeout(id) }, [toast])

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    setToken('')
    setUser(null)
    setUnreachable(false)
    setAttempt(0)
  }, [])

  const onInvalidSession = useCallback((message?: string) => {
    logout()
    setToast(message || 'Your session has expired. Please sign in again.')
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
      if (isInvalidSession(reason)) return onInvalidSession(reason.message)
      setUnreachable(true)
      timer = window.setTimeout(() => setAttempt(value => value + 1), Math.min(30_000, 2000 * 2 ** attempt))
    })
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [needsUser, token, attempt, onInvalidSession])

  // The server refuses everyone but the owner while NovaChat is paused. Before it says who this is, "unreachable" tells the same.
  const paused = site.paused && (user ? user.role !== 'owner' : unreachable)

  return <>
    <Announcement text={site.announcement} />
    {!token ? <AuthScreen site={site} onAuthenticated={onAuthenticated} />
      : paused ? <main className="auth-loading">
        <span className="brand-mark"><Sparkles size={18} fill="currentColor" /></span>
        <p role="status">NovaChat is paused for the moment. You are still signed in, and this page opens again by itself.</p>
        <button className="load-older" onClick={logout}>Log out</button>
      </main>
      : user ? <ChatApp key={user.id} token={token} user={user} theme={theme} toggleTheme={toggleTheme} notify={setToast} onUserChange={setUser} onNewSession={onAuthenticated} onLogout={logout} onInvalidSession={onInvalidSession} onSiteChange={setSite} />
        : <main className="auth-loading">
          <span className="brand-mark"><Sparkles size={18} fill="currentColor" /></span>
          {unreachable ? <>
            <p role="status">Cannot reach NovaChat yet. If the server was asleep, it needs about a minute to wake up. You are still signed in, and we keep trying.</p>
            <div className="auth-loading-actions">
              <button className="primary-button" onClick={() => setAttempt(value => value + 1)}>Try now</button>
              <button className="load-older" onClick={logout}>Log out</button>
            </div>
          </> : <span>Connecting to NovaChat…</span>}
        </main>}
    {toast && <Toast key={toast} text={toast} onClose={() => setToast('')} />}
  </>
}

export default App

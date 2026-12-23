import { useCallback, useEffect, useState } from 'react'
import { Toast } from '../components/Toast'
import { useSite } from '../hooks/useSite'
import { useTheme } from '../lib/theme'
import { AdminPage } from './AdminPage'
import { AdminSignIn } from './AdminSignIn'
import '../App.css'
import './admin.css'

/** Both are needed for every request. The session says who you are, the admin token that you typed the password. */
export interface AdminSession {
  token: string
  adminToken: string
  username: string
}

/** The admin website. It shares its server and its look with the chat website, and nothing else. */
export default function AdminApp() {
  // Kept only in memory, so closing or refreshing the page signs you out.
  const [session, setSession] = useState<AdminSession>()
  const [toast, setToast] = useState('')
  const { theme, toggleTheme } = useTheme()
  const { site, setSite } = useSite()

  useEffect(() => { if (!toast) return; const id = window.setTimeout(() => setToast(''), 5000); return () => window.clearTimeout(id) }, [toast])

  const lock = useCallback((message?: string) => { setSession(undefined); if (message) setToast(message) }, [])

  return <>
    {session ? <AdminPage session={session} site={site} onSiteChange={setSite} theme={theme} toggleTheme={toggleTheme} notify={setToast} onLock={lock} />
      : <AdminSignIn onSignedIn={setSession} />}
    {toast && <Toast key={toast} text={toast} onClose={() => setToast('')} />}
  </>
}

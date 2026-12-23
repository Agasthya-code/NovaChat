import { useCallback, useEffect, useState } from 'react'
import { Activity, Bug, Flag, LayoutDashboard, Lock, Moon, Settings, Sparkles, Sun, Users } from 'lucide-react'
import { TEAM } from '../lib/brand'
import type { Theme } from '../lib/theme'
import { api, ApiError, errorText, isInvalidSession, type Request } from '../services/api'
import type { AdminOverview, SiteSettings } from '../services/types'
import { ActivityLog } from './ActivityLog'
import type { AdminSession } from './AdminApp'
import { ErrorList } from './ErrorList'
import { Overview, type Period } from './Overview'
import { Reports } from './Reports'
import { SiteControls } from './SiteControls'
import { UserList } from './UserList'

const sections = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'reports', label: 'Reports', icon: Flag },
  { id: 'errors', label: 'Errors', icon: Bug },
  { id: 'settings', label: 'Site settings', icon: Settings },
  { id: 'activity', label: 'Activity log', icon: Activity },
] as const
export type Section = typeof sections[number]['id']

const REFUSED = [403, 423] // no longer the owner, or the 30 minutes are over
const REFRESH_EVERY = 30_000

interface Props {
  session: AdminSession
  site: SiteSettings
  onSiteChange: (site: SiteSettings) => void
  theme: Theme
  toggleTheme: () => void
  notify: (text: string) => void
  onLock: (message?: string) => void
}

/** What this page hides or shows is only for convenience. The server checks every single request. */
export function AdminPage({ session, site, onSiteChange, theme, toggleTheme, notify, onLock }: Props) {
  const [section, setSection] = useState<Section>('overview')
  const [period, setPeriod] = useState<Period>('14')
  const [overview, setOverview] = useState<AdminOverview>()
  const [overviewError, setOverviewError] = useState('')
  const { token, adminToken, username } = session
  const light = theme === 'light'

  const request: Request = useCallback(async <T,>(path: string, options?: RequestInit) => {
    try { return await api<T>(path, token, { ...options, headers: { 'x-admin-token': adminToken } }) }
    catch (reason) {
      if (isInvalidSession(reason) || (reason instanceof ApiError && REFUSED.includes(reason.status))) onLock(errorText(reason, ''))
      throw reason
    }
  }, [token, adminToken, onLock])

  const refreshOverview = useCallback(() => {
    request<AdminOverview>(`/admin/overview?days=${period}`)
      .then(result => { setOverview(result); setOverviewError('') })
      .catch(problem => setOverviewError(errorText(problem, 'Could not load the numbers.')))
  }, [request, period])

  useEffect(() => {
    refreshOverview()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') refreshOverview() }, REFRESH_EVERY)
    return () => window.clearInterval(timer)
  }, [refreshOverview])

  const waiting: Partial<Record<Section, number>> = { reports: overview?.stats.openReports, errors: overview?.stats.openErrors }
  const shared = { request, notify, onChanged: refreshOverview }
  return (
    <div className="admin">
      <aside className="admin-side">
        <div className="admin-brand">
          <span className="brand-mark"><Sparkles size={17} fill="currentColor" /></span>
          <span className="brand-name">{TEAM}</span>
        </div>
        <nav aria-label="Admin sections">
          {sections.map(({ id, label, icon: Icon }) => (
            <button key={id} className="admin-link" aria-current={id === section ? 'page' : undefined} onClick={() => setSection(id)}>
              <Icon size={17} /><span>{label}</span>
              {Boolean(waiting[id]) && <i className="unread" aria-label={`${waiting[id]} open`}>{waiting[id]}</i>}
            </button>
          ))}
        </nav>
        <div className="admin-side-end">
          <button className="admin-link" onClick={toggleTheme}>{light ? <Moon size={17} /> : <Sun size={17} />}<span>{light ? 'Dark' : 'Light'} appearance</span></button>
          <button className="admin-link" onClick={() => onLock()} title={`Signed in as @${username}`}><Lock size={17} /><span>Sign out</span></button>
        </div>
      </aside>
      <main className="admin-main">
        <h1>{sections.find(item => item.id === section)?.label}</h1>
        {site.paused && <div className="admin-warning" role="status">
          <span>NovaChat is paused. Only you can use it.</span>
          {section !== 'settings' && <button className="small-button" onClick={() => setSection('settings')}>Open site settings</button>}
        </div>}
        {section === 'overview' && <Overview overview={overview} error={overviewError} period={period} onPeriodChange={setPeriod} onOpen={setSection} />}
        {section === 'users' && <UserList {...shared} />}
        {section === 'reports' && <Reports {...shared} />}
        {section === 'errors' && <ErrorList {...shared} />}
        {section === 'settings' && <SiteControls request={request} notify={notify} site={site} onSiteChange={onSiteChange} />}
        {section === 'activity' && <ActivityLog request={request} />}
      </main>
    </div>
  )
}

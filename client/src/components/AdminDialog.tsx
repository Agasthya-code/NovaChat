import { useCallback, useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { formatDate } from '../lib/format'
import { errorText, type Request } from '../services/api'
import type { AdminReport, AdminStats, AdminUser, ReportStatus } from '../services/types'
import { Modal } from './Modal'
import { Stat } from './Stat'
import { Tabs } from './Tabs'

interface Props {
  request: Request
  notify: (text: string) => void
  onClose: () => void
}

/**
 * Hiding the button that opens this is only for convenience. The server checks
 * the admin role on every request, so opening it without the role shows nothing.
 */
export function AdminDialog({ request, notify, onClose }: Props) {
  const [tab, setTab] = useState<'reports' | 'users'>('reports')
  const [stats, setStats] = useState<AdminStats>()

  const refreshStats = useCallback(() => {
    request<{ stats: AdminStats }>('/admin/stats').then(result => setStats(result.stats)).catch(problem => notify(errorText(problem, 'Could not load the numbers.')))
  }, [request, notify])
  useEffect(refreshStats, [refreshStats])

  /** Suspends or restores an account. Returns true when it worked. */
  const setSuspended = async (user: { id: string; username: string }, suspend: boolean) => {
    if (suspend && !window.confirm(`Suspend @${user.username}? They are signed out at once and cannot sign in until you restore them.`)) return false
    try {
      await request(`/admin/users/${user.id}/${suspend ? 'suspend' : 'restore'}`, { method: 'POST' })
      notify(suspend ? `@${user.username} is suspended.` : `@${user.username} is restored.`)
      refreshStats()
      return true
    } catch (problem) { notify(errorText(problem, 'The account was not changed.')); return false }
  }

  return (
    <Modal title="Admin" className="wide" onClose={onClose}>
      <div className="stats">
        <Stat label="Users" value={stats?.total} />
        <Stat label="Online" value={stats?.online} />
        <Stat label="New this week" value={stats?.newThisWeek} />
        <Stat label="Suspended" value={stats?.suspended} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'reports', label: `Reports${stats?.openReports ? ` (${stats.openReports})` : ''}` }, { id: 'users', label: 'Users' }]} />
      {tab === 'reports' ? <Reports request={request} notify={notify} setSuspended={setSuspended} onChanged={refreshStats} /> : <Users request={request} setSuspended={setSuspended} />}
    </Modal>
  )
}

type SetSuspended = (user: { id: string; username: string }, suspend: boolean) => Promise<boolean>

/** Loads a list page by page. A new address starts again from the first page. */
function usePages<T extends { id: string }>(request: Request, path: string, key: string) {
  const [state, setState] = useState<{ path: string; items: T[]; page: number; hasMore: boolean; error: string }>()

  const load = useCallback((page: number, cancelled: () => boolean = () => false) => request<Record<string, unknown>>(`${path}&page=${page}`).then(result => {
    if (cancelled()) return
    const items = result[key] as T[]
    setState(prev => {
      const kept = page > 0 && prev?.path === path ? prev.items.filter(old => !items.some(item => item.id === old.id)) : []
      return { path, items: [...kept, ...items], page, hasMore: Boolean(result.hasMore), error: '' }
    })
  }).catch(problem => { if (!cancelled()) setState({ path, items: [], page: 0, hasMore: false, error: errorText(problem, 'Could not load this list.') }) }), [request, path, key])

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => { void load(0, () => cancelled) }, 200)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [load])

  const current = state?.path === path ? state : undefined
  return {
    items: current?.items ?? [],
    loading: !current,
    error: current?.error ?? '',
    hasMore: current?.hasMore ?? false,
    loadMore: () => void load((current?.page ?? 0) + 1),
    reload: () => void load(0),
  }
}

function ListEnd({ loading, error, empty, hasMore, onMore }: { loading: boolean; error: string; empty: string; hasMore: boolean; onMore: () => void }) {
  if (loading) return <div className="no-results" role="status">Loading…</div>
  if (error) return <div className="form-error" role="alert">{error}</div>
  if (hasMore) return <button className="load-older centered" onClick={onMore}>Show more</button>
  return empty ? <div className="no-results">{empty}</div> : null
}

function Users({ request, setSuspended }: { request: Request; setSuspended: SetSuspended }) {
  const [query, setQuery] = useState('')
  const [suspendedOnly, setSuspendedOnly] = useState(false)
  const { items, reload, loadMore, ...list } = usePages<AdminUser>(request, `/admin/users?q=${encodeURIComponent(query.trim())}${suspendedOnly ? '&status=suspended' : ''}`, 'users')

  return <>
    <div className="new-chat-search">
      <Search size={16} />
      <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Name or username" aria-label="Search all users" />
    </div>
    <label className="check"><input type="checkbox" checked={suspendedOnly} onChange={event => setSuspendedOnly(event.target.checked)} /> Suspended only</label>
    <ul className="cards">
      {items.map(user => (
        <li key={user.id} className="card-row">
          <div>
            <b>{user.name}</b> <span className="handle">@{user.username}</span>
            <time>Joined {formatDate(user.createdAt)}</time>
          </div>
          {user.role === 'admin' ? <span className="status">admin</span>
            : <button className={`small-button ${user.suspendedAt ? '' : 'danger'}`} onClick={async () => { if (await setSuspended(user, !user.suspendedAt)) reload() }}>{user.suspendedAt ? 'Restore' : 'Suspend'}</button>}
        </li>
      ))}
    </ul>
    <ListEnd {...list} empty={items.length ? '' : 'No users found.'} onMore={loadMore} />
  </>
}

function Reports({ request, notify, setSuspended, onChanged }: { request: Request; notify: (text: string) => void; setSuspended: SetSuspended; onChanged: () => void }) {
  const [status, setStatus] = useState<ReportStatus>('open')
  const { items, reload, loadMore, ...list } = usePages<AdminReport>(request, `/admin/reports?status=${status}`, 'reports')

  const move = async (report: AdminReport, next: ReportStatus) => {
    try {
      await request(`/admin/reports/${report.id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) })
      reload()
      onChanged()
    } catch (problem) { notify(errorText(problem, 'The report was not changed.')) }
  }

  return <>
    <div className="filter">
      <label htmlFor="report-status">Show</label>
      <select id="report-status" value={status} onChange={event => setStatus(event.target.value as ReportStatus)}>
        <option value="open">Open</option>
        <option value="resolved">Resolved</option>
        <option value="dismissed">Dismissed</option>
      </select>
    </div>
    <ul className="cards">
      {items.map(report => {
        const person = report.reportedUser
        return (
          <li key={report.id}>
            <div className="card-top">
              <b>{person ? `@${person.username}: ${report.reason}` : 'Bug'}</b>
              {person?.suspendedAt && <span className="status">suspended</span>}
            </div>
            <p>{report.details || 'No details given.'}</p>
            <time>From @{report.reporterUsername}, {formatDate(report.createdAt)}</time>
            <div className="card-actions">
              {report.status === 'open' ? <>
                <button className="small-button" onClick={() => void move(report, 'resolved')}>Resolve</button>
                <button className="small-button" onClick={() => void move(report, 'dismissed')}>Dismiss</button>
              </> : <button className="small-button" onClick={() => void move(report, 'open')}>Reopen</button>}
              {person && person.role !== 'admin' && <button className={`small-button ${person.suspendedAt ? '' : 'danger'}`} onClick={async () => { if (await setSuspended(person, !person.suspendedAt)) reload() }}>{person.suspendedAt ? 'Restore user' : 'Suspend user'}</button>}
            </div>
          </li>
        )
      })}
    </ul>
    <ListEnd {...list} empty={items.length ? '' : `No ${status} reports.`} onMore={loadMore} />
  </>
}

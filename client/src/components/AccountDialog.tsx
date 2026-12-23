import { useEffect, useState, type FormEvent } from 'react'
import { Bug } from 'lucide-react'
import type { KeepMode } from '../lib/deviceStore'
import { formatDate } from '../lib/format'
import { errorText, type Request } from '../services/api'
import type { AuthResponse, ChatStats, OwnReport, User } from '../services/types'
import { ChatStorage } from './ChatStorage'
import { LocationChoice } from './LocationChoice'
import { Modal } from './Modal'
import { PrivacyNote } from './PrivacyNote'
import { Stat } from './Stat'
import { Tabs } from './Tabs'

export type AccountTab = 'dashboard' | 'profile' | 'password' | 'privacy'

interface Props {
  startTab: AccountTab
  user: User
  stats: ChatStats
  keepMode: KeepMode
  onKeepModeChange: (mode: KeepMode) => void
  onClearChats: () => void
  request: Request
  notify: (text: string) => void
  onUserChange: (user: User) => void
  onNewSession: (data: AuthResponse) => void
  onReportBug: () => void
  onClose: () => void
}

export function AccountDialog({ startTab, onClose, ...props }: Props) {
  const [tab, setTab] = useState(startTab)
  return (
    <Modal title="Your account" className="wide" onClose={onClose}>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'dashboard', label: 'Dashboard' }, { id: 'profile', label: 'Profile' }, { id: 'password', label: 'Password' }, { id: 'privacy', label: 'Privacy' }]} />
      {tab === 'dashboard' && <Dashboard {...props} />}
      {tab === 'profile' && <ProfileForm {...props} />}
      {tab === 'password' && <PasswordForm {...props} />}
      {tab === 'privacy' && <><LocationChoice {...props} /><PrivacyNote /></>}
    </Modal>
  )
}

type PanelProps = Omit<Props, 'startTab' | 'onClose'>

const reasonLabels: Record<string, string> = { spam: 'spam', harassment: 'harassment', impersonation: 'impersonation', other: 'other' }

function Dashboard({ stats, keepMode, onKeepModeChange, onClearChats, request, onReportBug }: PanelProps) {
  const [reports, setReports] = useState<OwnReport[]>()
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    request<{ reports: OwnReport[] }>('/reports/mine')
      .then(result => { if (!cancelled) setReports(result.reports) })
      .catch(problem => { if (!cancelled) setError(errorText(problem, 'Could not load your reports.')) })
    return () => { cancelled = true }
  }, [request])

  return <>
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="stats">
      <Stat label="Chats" value={stats.chats} />
      <Stat label="Sent" value={stats.sent} />
      <Stat label="Received" value={stats.received} />
      <Stat label="Unread" value={stats.unread} />
    </div>
    <ChatStorage mode={keepMode} onChange={onKeepModeChange} onClearAll={onClearChats} />
    <div className="list-heading">
      <h3>My reports</h3>
      <button className="small-button" onClick={onReportBug}><Bug size={15} /> Report a bug</button>
    </div>
    {reports?.length === 0 && <div className="no-results">You have not sent any reports.</div>}
    <ul className="cards">
      {reports?.map(report => (
        <li key={report.id}>
          <div className="card-top">
            <b>{report.kind === 'bug' ? 'Bug' : `@${report.reportedUsername}: ${reasonLabels[report.reason] ?? report.reason}`}</b>
            <span className={`status ${report.status}`}>{report.status}</span>
          </div>
          {report.details && <p>{report.details}</p>}
          <time>{formatDate(report.createdAt)}</time>
        </li>
      ))}
    </ul>
  </>
}

function ProfileForm({ user, request, notify, onUserChange }: PanelProps) {
  const [name, setName] = useState(user.name)
  const [username, setUsername] = useState(user.username)
  const [bio, setBio] = useState(user.bio ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = await request<{ user: User }>('/users/me', { method: 'PATCH', body: JSON.stringify({ name, username, bio }) })
      onUserChange(result.user)
      notify('Your profile is saved.')
    } catch (problem) { setError(errorText(problem, 'Your profile was not saved.')) }
    finally { setBusy(false) }
  }

  return (
    <form className="form" onSubmit={submit}>
      <label htmlFor="profile-name">Name</label>
      <input id="profile-name" autoComplete="name" value={name} onChange={event => setName(event.target.value)} required minLength={2} maxLength={60} />
      <label htmlFor="profile-username">Username</label>
      <input id="profile-username" autoComplete="off" autoCapitalize="none" spellCheck={false} value={username} onChange={event => setUsername(event.target.value.toLowerCase())} required minLength={3} maxLength={24} pattern="[a-z0-9_]+" title="Letters, numbers and underscores only" />
      <label htmlFor="profile-bio">Bio</label>
      <textarea id="profile-bio" rows={3} value={bio} onChange={event => setBio(event.target.value)} maxLength={200} placeholder="A few words about you" />
      <span className="form-hint">{bio.length} of 200</span>
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
    </form>
  )
}

function PasswordForm({ user, request, notify, onNewSession }: PanelProps) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (newPassword !== confirmPassword) return setError('The new passwords do not match.')
    setBusy(true)
    try {
      onNewSession(await request<AuthResponse>('/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }))
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('')
      notify('Your password is changed. Other devices are signed out.')
    } catch (problem) { setError(errorText(problem, 'Your password was not changed.')) }
    finally { setBusy(false) }
  }

  return (
    <form className="form" onSubmit={submit}>
      <input type="email" name="username" autoComplete="username" value={user.email ?? ''} readOnly hidden />
      <label htmlFor="current-password">Current password</label>
      <input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} required maxLength={72} />
      <label htmlFor="new-password">New password</label>
      <input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} required minLength={8} maxLength={72} />
      <label htmlFor="confirm-password">Confirm new password</label>
      <input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} required maxLength={72} />
      <span className="form-hint">Changing your password signs out all your other devices.</span>
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
    </form>
  )
}

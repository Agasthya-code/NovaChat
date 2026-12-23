import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Modal } from '../components/Modal'
import { formatDate, formatDateTime, formatDuration, formatSize } from '../lib/format'
import { errorText, type Request } from '../services/api'
import type { AdminUserDetails } from '../services/types'
import { MapLink } from './MapLink'

interface Props {
  userId: string
  request: Request
  notify: (text: string) => void
  onChanged: () => void
  onClose: () => void
}

/** Everything the owner can do with one account. */
export function UserDialog({ userId, request, notify, onChanged, onClose }: Props) {
  const [user, setUser] = useState<AdminUserDetails>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [temporaryPassword, setTemporaryPassword] = useState('')

  const load = useCallback(() => request<{ user: AdminUserDetails }>(`/admin/users/${userId}`).then(result => setUser(result.user)), [request, userId])
  useEffect(() => { load().catch(problem => setError(errorText(problem, 'Could not load this account.'))) }, [load])

  /** Sends one change. Returns the answer, or undefined when it failed. */
  const act = async <T,>(path: string, method: string, body?: object) => {
    setError('')
    setBusy(true)
    try {
      const result = await request<T>(`/admin/users/${userId}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
      onChanged()
      return result
    } catch (problem) { setError(errorText(problem, 'The account was not changed.')) }
    finally { setBusy(false) }
  }
  const refresh = () => load().catch(() => {}) // the change itself worked, so a failed refresh is not worth an error

  if (!user) return <Modal title="Account" className="wide" onClose={onClose}>{error ? <div className="form-error" role="alert">{error}</div> : <div className="no-results" role="status">Loading…</div>}</Modal>

  const handle = `@${user.username}`
  const suspend = async () => {
    if (!window.confirm(`Suspend ${handle}? They are signed out at once and cannot sign in until you restore them.`)) return
    if (await act('/suspend', 'POST')) { notify(`${handle} is suspended.`); void refresh() }
  }
  const restore = async () => { if (await act('/restore', 'POST')) { notify(`${handle} is restored.`); void refresh() } }
  const signOut = async () => {
    if (!window.confirm(`Sign ${handle} out on every device? They can sign in again with their password.`)) return
    if (await act('/sign-out', 'POST')) { notify(`${handle} is signed out everywhere.`); void refresh() }
  }
  const resetPassword = async () => {
    if (!window.confirm(`Replace the password of ${handle}? Their old password stops working and they are signed out. Do this only if they asked you to.`)) return
    const result = await act<{ password: string }>('/temporary-password', 'POST')
    if (result) { setTemporaryPassword(result.password); void refresh() }
  }

  return (
    <Modal title={user.name} className="wide" onClose={onClose}>
      <dl className="facts">
        <dt>Username</dt><dd>{handle}</dd>
        <dt>Email</dt><dd>{user.email}</dd>
        <dt>Joined</dt><dd>{formatDate(user.createdAt)}</dd>
        <dt>Status</dt><dd>{user.suspendedAt ? `Suspended since ${formatDate(user.suspendedAt)}` : user.online ? 'Online now' : 'Offline'}</dd>
        <dt>Last here</dt><dd>{user.lastSeenAt ? formatDateTime(user.lastSeenAt) : 'Not yet'}</dd>
        <dt>Time in the app</dt><dd>{formatDuration(user.activeSeconds)} in total, {formatDuration(user.weekSeconds)} in the last 7 days</dd>
        <dt>Messages sent</dt><dd>{user.messagesSent.toLocaleString('en')}</dd>
        <dt>Chats on their device</dt><dd>{user.device ? `${formatSize(user.device.chatBytes)}, ${user.device.chatMessages.toLocaleString('en')} messages (reported ${formatDateTime(user.device.reportedAt)})` : 'Not reported yet'}</dd>
        <dt>On the server</dt><dd>{formatSize(user.storage.accountBytes)} account, {formatSize(user.storage.waitingBytes)} in {user.storage.waitingMessages} undelivered messages</dd>
        <dt>Approximate area</dt><dd>{user.location ? <><MapLink {...user.location} />, shared {formatDate(user.location.updatedAt)}</> : 'Not shared'}</dd>
        <dt>Reports</dt><dd>{user.reportsAbout} about them, {user.reportsSent} sent by them</dd>
      </dl>
      {error && <div className="form-error" role="alert">{error}</div>}
      {user.role === 'owner' ? <p className="dialog-note">This is your own account, so it cannot be changed here. Use “Your account” on the chat website.</p> : <>
        <section className="dialog-part">
          <h3>Access</h3>
          <div className="card-actions">
            {user.suspendedAt ? <button className="small-button" disabled={busy} onClick={() => void restore()}>Restore account</button>
              : <button className="small-button danger" disabled={busy} onClick={() => void suspend()}>Suspend account</button>}
            <button className="small-button" disabled={busy} onClick={() => void signOut()}>Sign out everywhere</button>
            <button className="small-button" disabled={busy} onClick={() => void resetPassword()}>Set temporary password</button>
          </div>
          {temporaryPassword && <div className="secret" role="status">
            <span>Temporary password for {handle}. It is shown only once. They should change it after signing in.</span>
            <code>{temporaryPassword}</code>
          </div>}
        </section>
        <ProfileForm key={`${user.name}|${user.username}|${user.bio}`} user={user} busy={busy} onSave={async profile => { if (await act('', 'PATCH', profile)) { notify('The profile is saved.'); void refresh() } }} />
        <DeleteForm username={user.username} busy={busy} onDelete={async username => { if (await act('', 'DELETE', { username })) { notify(`${handle} is deleted.`); onClose() } }} />
      </>}
    </Modal>
  )
}

function ProfileForm({ user, busy, onSave }: { user: AdminUserDetails; busy: boolean; onSave: (profile: { name: string; username: string; bio: string }) => Promise<void> }) {
  const [name, setName] = useState(user.name)
  const [username, setUsername] = useState(user.username)
  const [bio, setBio] = useState(user.bio)
  const submit = (event: FormEvent) => { event.preventDefault(); void onSave({ name, username, bio }) }

  return (
    <form className="form dialog-part" onSubmit={submit}>
      <h3>Profile</h3>
      <label htmlFor="edit-name">Name</label>
      <input id="edit-name" autoComplete="off" value={name} onChange={event => setName(event.target.value)} required minLength={2} maxLength={60} />
      <label htmlFor="edit-username">Username</label>
      <input id="edit-username" autoComplete="off" autoCapitalize="none" spellCheck={false} value={username} onChange={event => setUsername(event.target.value.toLowerCase())} required minLength={3} maxLength={24} pattern="[a-z0-9_]+" title="Letters, numbers and underscores only" />
      <label htmlFor="edit-bio">Bio</label>
      <textarea id="edit-bio" rows={2} value={bio} onChange={event => setBio(event.target.value)} maxLength={200} />
      <button className="small-button form-button" disabled={busy}>Save profile</button>
    </form>
  )
}

function DeleteForm({ username, busy, onDelete }: { username: string; busy: boolean; onDelete: (typed: string) => Promise<void> }) {
  const [typed, setTyped] = useState('')
  const submit = (event: FormEvent) => { event.preventDefault(); void onDelete(typed) }

  return (
    <form className="form dialog-part" onSubmit={submit}>
      <h3>Delete account</h3>
      <p>This removes the account, its chats and its undelivered messages. It cannot be undone. Reports stay. To keep someone out for now, suspend them instead.</p>
      <label htmlFor="delete-username">Type {username} to confirm</label>
      <input id="delete-username" autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={event => setTyped(event.target.value)} />
      <button className="small-button danger form-button" disabled={busy || typed.trim().toLowerCase() !== username}>Delete forever</button>
    </form>
  )
}

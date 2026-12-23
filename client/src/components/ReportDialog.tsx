import { useState, type FormEvent } from 'react'
import { ShieldCheck } from 'lucide-react'
import { TEAM, TEAM_EXPLAINED } from '../lib/brand'
import { formatDateTime } from '../lib/format'
import { errorText, type Request } from '../services/api'
import type { Message, User } from '../services/types'
import { Modal } from './Modal'

const MAX_MESSAGES = 50 // the server accepts no more

const reasons = [
  { id: 'spam', label: 'Spam or scam' },
  { id: 'harassment', label: 'Harassment or threats' },
  { id: 'impersonation', label: 'Pretending to be someone else' },
  { id: 'other', label: 'Something else' },
]

interface Props {
  /** The person to report. Without one, the dialog reports a bug. */
  person?: User
  /** The chat with that person, as far as this device has it. */
  messages?: Message[]
  request: Request
  onSent: () => void
  onClose: () => void
}

/** Step one asks what happened. Step two asks for permission to see the chat, which only this device has. */
export function ReportDialog({ person, messages = [], request, onSent, onClose }: Props) {
  const [askingPermission, setAskingPermission] = useState(false)
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const send = async (allowed: Message[]) => {
    setError('')
    setBusy(true)
    try {
      const body = person ? { kind: 'user', userId: person.id, reason, details, messages: allowed } : { kind: 'bug', details }
      await request('/reports', { method: 'POST', body: JSON.stringify(body) })
      onSent()
    } catch (problem) {
      setError(errorText(problem, 'The report was not sent.'))
      setBusy(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (person && messages.length > 0) setAskingPermission(true)
    else void send([])
  }

  if (person && askingPermission) return <ChatPermission key="permission" person={person} messages={messages.slice(-MAX_MESSAGES)} error={error} busy={busy} onAnswer={allowed => void send(allowed)} onClose={onClose} />

  return (
    <Modal title={person ? `Report ${person.name}` : 'Report a bug'} onClose={onClose}>
      <p>{person ? `Your report goes to ${TEAM_EXPLAINED}. We do not tell this person who reported them.` : 'Tell us what you did, what happened, and what you expected.'}</p>
      <form className="form" onSubmit={submit}>
        {person && <fieldset className="choices">
          <legend>Reason</legend>
          {reasons.map(item => <label key={item.id}><input type="radio" name="reason" value={item.id} checked={reason === item.id} onChange={() => setReason(item.id)} required /> {item.label}</label>)}
        </fieldset>}
        <label htmlFor="report-details">{person ? 'Details (optional)' : 'What went wrong?'}</label>
        <textarea id="report-details" rows={4} data-autofocus={person ? undefined : true} value={details} onChange={event => setDetails(event.target.value)} required={!person} minLength={person ? undefined : 10} maxLength={1000} />
        {error && <div className="form-error" role="alert">{error}</div>}
        <button className="primary-button" disabled={busy}>{busy ? 'Sending…' : person && messages.length > 0 ? 'Continue' : 'Send report'}</button>
      </form>
    </Modal>
  )
}

interface PermissionProps {
  person: User
  messages: Message[]
  error: string
  busy: boolean
  /** Gets the messages that may be seen. An empty list means "Don't allow". */
  onAnswer: (allowed: Message[]) => void
  onClose: () => void
}

function ChatPermission({ person, messages, error, busy, onAnswer, onClose }: PermissionProps) {
  const [leftOut, setLeftOut] = useState<string[]>([])
  const allowed = messages.filter(item => !leftOut.includes(item.id))
  const toggle = (id: string) => setLeftOut(ids => ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id])

  return (
    <Modal title={`Allow ${TEAM} to see this chat?`} onClose={onClose}>
      <p>{TEAM_EXPLAINED}, uses it only to check your report about {person.name}. It sees the messages below, from both of you, and nothing else. They are deleted after 90 days. Untick a message to leave it out.</p>
      <div className="evidence-list">
        {messages.map(item => <label key={item.id}>
          <input type="checkbox" checked={!leftOut.includes(item.id)} onChange={() => toggle(item.id)} />
          <span><b>{item.senderId === person.id ? person.name : 'You'}</b> {item.content}<time>{formatDateTime(item.createdAt)}</time></span>
        </label>)}
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="permission-answers">
        <button className="load-older" disabled={busy} onClick={() => onAnswer([])}>Don’t allow, just report</button>
        <button className="primary-button" disabled={busy || !allowed.length} onClick={() => onAnswer(allowed)}><ShieldCheck size={16} /> {busy ? 'Sending…' : allowed.length === 1 ? 'Allow 1 message' : `Allow ${allowed.length} messages`}</button>
      </div>
    </Modal>
  )
}

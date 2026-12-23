import { useState, type FormEvent } from 'react'
import { errorText, type Request } from '../services/api'
import type { User } from '../services/types'
import { Modal } from './Modal'

const reasons = [
  { id: 'spam', label: 'Spam or scam' },
  { id: 'harassment', label: 'Harassment or threats' },
  { id: 'impersonation', label: 'Pretending to be someone else' },
  { id: 'other', label: 'Something else' },
]

interface Props {
  /** The person to report. Without one, the dialog reports a bug. */
  person?: User
  request: Request
  onSent: () => void
  onClose: () => void
}

export function ReportDialog({ person, request, onSent, onClose }: Props) {
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const body = person ? { kind: 'user', userId: person.id, reason, details } : { kind: 'bug', details }
      await request('/reports', { method: 'POST', body: JSON.stringify(body) })
      onSent()
    } catch (problem) {
      setError(errorText(problem, 'The report was not sent.'))
      setBusy(false)
    }
  }

  return (
    <Modal title={person ? `Report ${person.name}` : 'Report a bug'} onClose={onClose}>
      <p>{person ? 'Administrators see what you write here. They cannot see your chat, and we do not tell this person who reported them.' : 'Tell us what you did, what happened, and what you expected.'}</p>
      <form className="form" onSubmit={submit}>
        {person && <fieldset className="choices">
          <legend>Reason</legend>
          {reasons.map(item => <label key={item.id}><input type="radio" name="reason" value={item.id} checked={reason === item.id} onChange={() => setReason(item.id)} required /> {item.label}</label>)}
        </fieldset>}
        <label htmlFor="report-details">{person ? 'Details (optional)' : 'What went wrong?'}</label>
        <textarea id="report-details" rows={4} data-autofocus={person ? undefined : true} value={details} onChange={event => setDetails(event.target.value)} required={!person} minLength={person ? undefined : 10} maxLength={1000} />
        {error && <div className="form-error" role="alert">{error}</div>}
        <button className="primary-button" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
      </form>
    </Modal>
  )
}

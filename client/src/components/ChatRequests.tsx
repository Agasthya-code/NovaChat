import { Check, X } from 'lucide-react'
import type { Conversation } from '../services/types'
import { Avatar } from './Avatar'

interface Props {
  requests: Conversation[]
  onAccept: (id: string) => void
  /** Declines a received request, or takes back a sent one. */
  onClose: (id: string) => void
}

export function ChatRequests({ requests, onAccept, onClose }: Props) {
  if (requests.length === 0) return null
  // Received requests come first, because they need an answer.
  const sorted = [...requests].sort((a, b) => Number(a.requestedByMe) - Number(b.requestedByMe))
  return <>
    <div className="section-heading">CHAT REQUESTS</div>
    <ul className="requests" aria-label="Chat requests">
      {sorted.map(({ id, user, requestedByMe }) => (
        <li key={id}>
          <Avatar user={user} />
          <div className="conversation-copy">
            <div className="conversation-top"><b>{user.name}</b></div>
            <div className="conversation-bottom"><span>{requestedByMe ? 'Waiting for an answer' : `@${user.username}`}</span></div>
          </div>
          {!requestedByMe && <button className="icon-button accept" onClick={() => onAccept(id)} aria-label={`Accept ${user.name}`} title="Accept"><Check size={18} /></button>}
          <button className="icon-button" onClick={() => onClose(id)} aria-label={requestedByMe ? `Take back the request to ${user.name}` : `Decline ${user.name}`} title={requestedByMe ? 'Take back' : 'Decline'}><X size={18} /></button>
        </li>
      ))}
    </ul>
  </>
}

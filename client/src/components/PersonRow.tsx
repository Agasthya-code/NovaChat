import type { User } from '../services/types'
import { Avatar } from './Avatar'

/** A search result. The label says what pressing it does. */
export function PersonRow({ person, action, onSelect }: { person: User; action: string; onSelect: () => void }) {
  return (
    <button className="conversation" onClick={onSelect} disabled={action === 'Request sent'}>
      <Avatar user={person} />
      <div className="conversation-copy">
        <div className="conversation-top"><b>{person.name}</b></div>
        <div className="conversation-bottom"><span>@{person.username}</span></div>
      </div>
      <span className="person-action">{action}</span>
    </button>
  )
}

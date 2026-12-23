import { ChevronRight, CircleHelp, Search } from 'lucide-react'
import type { SearchResponseUser } from '../services/types'
import { Avatar } from './Avatar'
import { Modal } from './Modal'

interface Props {
  query: string
  people: SearchResponseUser[]
  onQueryChange: (value: string) => void
  onSelect: (person: SearchResponseUser) => void
  onClose: () => void
}

export function NewMessageDialog({ query, people, onQueryChange, onSelect, onClose }: Props) {
  const longEnough = query.trim().length >= 2
  return (
    <Modal title="New message" onClose={onClose}>
      <p>Search NovaChat users by name or username.</p>
      <div className="new-chat-search">
        <Search size={16} />
        <input data-autofocus value={query} onChange={event => onQueryChange(event.target.value)} placeholder="Name or username" aria-label="Name or username" />
      </div>
      <div className="new-chat-results">
        {people.map(person => (
          <button key={person.id} className="conversation" onClick={() => onSelect(person)}>
            <Avatar user={person} />
            <div className="conversation-copy">
              <div className="conversation-top"><b>{person.name}</b></div>
              <div className="conversation-bottom"><span>@{person.username}</span></div>
            </div>
            <ChevronRight size={16} />
          </button>
        ))}
        {!longEnough && <span className="new-chat-empty">Type at least 2 characters to search.</span>}
        {longEnough && people.length === 0 && <span className="new-chat-empty">No matching users found.</span>}
      </div>
      <div className="modal-foot"><CircleHelp size={14} /> Only registered users can be messaged</div>
    </Modal>
  )
}

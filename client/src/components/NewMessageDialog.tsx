import { CircleHelp, Search } from 'lucide-react'
import type { User } from '../services/types'
import { Modal } from './Modal'
import { PersonRow } from './PersonRow'

interface Props {
  query: string
  people: User[]
  actionFor: (person: User) => string
  onQueryChange: (value: string) => void
  onSelect: (person: User) => void
  onClose: () => void
}

export function NewMessageDialog({ query, people, actionFor, onQueryChange, onSelect, onClose }: Props) {
  const longEnough = query.trim().length >= 2
  return (
    <Modal title="New chat" onClose={onClose}>
      <p>Search by name or username, then send a chat request.</p>
      <div className="new-chat-search">
        <Search size={16} />
        <input data-autofocus value={query} onChange={event => onQueryChange(event.target.value)} maxLength={60} placeholder="Name or username" aria-label="Name or username" />
      </div>
      <div className="new-chat-results">
        {people.map(person => <PersonRow key={person.id} person={person} action={actionFor(person)} onSelect={() => onSelect(person)} />)}
        {!longEnough && <span className="new-chat-empty">Type at least 2 characters to search.</span>}
        {longEnough && people.length === 0 && <span className="new-chat-empty">No matching users found.</span>}
      </div>
      <div className="modal-foot"><CircleHelp size={14} /> You can write once they accept your request</div>
    </Modal>
  )
}

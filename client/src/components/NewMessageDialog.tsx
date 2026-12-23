import { useEffect, useRef } from 'react'
import { ChevronRight, CircleHelp, MessageCircle, Search, X } from 'lucide-react'
import type { SearchResponseUser } from '../services/types'
import { Avatar } from './Avatar'

interface Props {
  query: string
  people: SearchResponseUser[]
  onQueryChange: (value: string) => void
  onSelect: (person: SearchResponseUser) => void
  onClose: () => void
}

export function NewMessageDialog({ query, people, onQueryChange, onSelect, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // showModal() gives us Esc to close, keyboard focus kept inside the dialog,
  // and focus returned to where it was. The browser does this work for us.
  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    inputRef.current?.focus() // showModal() would focus the Close button first
    return () => dialog?.close()
  }, [])

  const longEnough = query.trim().length >= 2
  return (
    <dialog
      ref={dialogRef}
      className="new-chat-modal"
      aria-labelledby="new-message-title"
      onCancel={event => { event.preventDefault(); onClose() }}
      onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <div className="modal-body">
        <div className="modal-icon"><MessageCircle size={20} /></div>
        <button className="icon-button modal-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
        <h2 id="new-message-title">New message</h2>
        <p>Search NovaChat users by name or username.</p>
        <div className="new-chat-search">
          <Search size={16} />
          <input ref={inputRef} value={query} onChange={event => onQueryChange(event.target.value)} placeholder="Name or username" aria-label="Name or username" />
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
      </div>
    </dialog>
  )
}

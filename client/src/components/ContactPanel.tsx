import { Eraser, Flag, UserX, X } from 'lucide-react'
import type { Conversation } from '../services/types'
import { Avatar } from './Avatar'

interface Props {
  chat: Conversation
  onReport: () => void
  onClear: () => void
  onEnd: () => void
  onClose: () => void
}

export function ContactPanel({ chat, onReport, onClear, onEnd, onClose }: Props) {
  const { user } = chat
  const firstName = user.name.split(' ')[0]
  const clear = () => { if (window.confirm(`Delete your copy of this chat from this device? ${firstName} keeps their own copy.`)) onClear() }
  const end = () => { if (window.confirm(`End the chat with ${firstName}? You both can no longer write, and undelivered messages are deleted. ${firstName} cannot send you a new request, but you can send one.`)) onEnd() }
  return (
    <aside className="info-panel" aria-label="Contact details">
      <div className="info-heading">
        <span>CONTACT DETAILS</span>
        <button className="icon-button" onClick={onClose} aria-label="Close contact details"><X size={18} /></button>
      </div>
      <div className="profile-block">
        <Avatar user={user} size="large" />
        <h2>{user.name}</h2>
        <span className="handle">@{user.username}</span>
        {chat.status === 'accepted' && <div className="profile-status">
          <i className={user.online ? 'status-online' : 'status-offline'} />
          {user.online ? 'Online now' : 'Offline'}
        </div>}
        {user.bio && <p className="profile-bio">{user.bio}</p>}
      </div>
      <button className="settings-link" onClick={clear}><Eraser size={16} /> Clear chat on this device</button>
      {chat.status === 'accepted' && <button className="settings-link" onClick={end}><UserX size={16} /> End chat</button>}
      <button className="settings-link" onClick={onReport}><Flag size={16} /> Report {firstName}</button>
    </aside>
  )
}

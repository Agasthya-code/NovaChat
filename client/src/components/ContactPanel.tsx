import { Flag, X } from 'lucide-react'
import type { User } from '../services/types'
import { Avatar } from './Avatar'

export function ContactPanel({ user, onReport, onClose }: { user: User; onReport: () => void; onClose: () => void }) {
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
        <div className="profile-status">
          <i className={user.online ? 'status-online' : 'status-offline'} />
          {user.online ? 'Online now' : 'Offline'}
        </div>
        {user.bio && <p className="profile-bio">{user.bio}</p>}
      </div>
      <button className="settings-link report-link" onClick={onReport}><Flag size={16} /> Report {user.name.split(' ')[0]}</button>
    </aside>
  )
}

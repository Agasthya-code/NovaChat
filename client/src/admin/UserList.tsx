import { useState } from 'react'
import { Search } from 'lucide-react'
import { Avatar } from '../components/Avatar'
import { formatDate, formatDateTime, formatDuration } from '../lib/format'
import type { Request } from '../services/api'
import type { AdminUser } from '../services/types'
import { ListEnd } from './ListEnd'
import { UserDialog } from './UserDialog'
import { usePages } from './usePages'

interface Props {
  request: Request
  notify: (text: string) => void
  onChanged: () => void
}

export function UserList({ request, notify, onChanged }: Props) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [openId, setOpenId] = useState('')
  const { items, reload, loadMore, ...list } = usePages<AdminUser>(request, `/admin/users?q=${encodeURIComponent(query.trim())}&status=${status}`, 'users')

  return <>
    <div className="admin-tools">
      <div className="new-chat-search">
        <Search size={16} />
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Name, username or full email" aria-label="Search all users" />
      </div>
      <div className="filter">
        <label htmlFor="user-status">Show</label>
        <select id="user-status" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="all">Everyone</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>
    </div>
    <ul className="cards">
      {items.map(user => (
        <li key={user.id} className="card-row">
          <Avatar user={user} />
          <div className="card-main">
            <b>{user.name}</b> <span className="handle">@{user.username}</span>
            <time>Joined {formatDate(user.createdAt)}, {user.lastSeenAt ? `last here ${formatDateTime(user.lastSeenAt)}, ${formatDuration(user.activeSeconds)} in the app` : 'not here since then'}</time>
          </div>
          {user.role === 'owner' && <span className="status">owner</span>}
          {user.suspendedAt && <span className="status">suspended</span>}
          <button className="small-button" onClick={() => setOpenId(user.id)} aria-label={`Manage @${user.username}`}>Manage</button>
        </li>
      ))}
    </ul>
    <ListEnd {...list} empty={items.length ? '' : 'No users found.'} onMore={loadMore} />
    {openId && <UserDialog userId={openId} request={request} notify={notify} onChanged={() => { reload(); onChanged() }} onClose={() => setOpenId('')} />}
  </>
}

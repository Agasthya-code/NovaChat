import { TEAM } from '../lib/brand'
import { formatDateTime } from '../lib/format'
import type { Request } from '../services/api'
import type { AdminAction } from '../services/types'
import { ListEnd } from './ListEnd'
import { usePages } from './usePages'

const labels: Record<string, string> = {
  unlock: `Signed in to ${TEAM}`,
  'unlock-failed': `Wrong password for ${TEAM}`,
  suspend: 'Suspended',
  restore: 'Restored',
  'sign-out': 'Signed out everywhere',
  'temporary-password': 'Set a temporary password for',
  'edit-profile': 'Edited the profile of',
  delete: 'Deleted',
  report: 'Report updated',
  'open-signups': 'Opened new accounts',
  'close-signups': 'Closed new accounts',
  'error-fixed': 'Marked an error as fixed',
  'error-reopened': 'Opened an error again',
  pause: 'Paused NovaChat',
  resume: 'Opened NovaChat again',
  announcement: 'Changed the announcement',
}

export function ActivityLog({ request }: { request: Request }) {
  const { items, loadMore, reload: _reload, ...list } = usePages<AdminAction>(request, '/admin/activity', 'actions')
  return <>
    <p className="admin-intro">Everything done in this panel. If you see a sign-in that was not you, change your password on the chat website. That signs everyone out here too.</p>
    <ul className="cards">
      {items.map(item => (
        <li key={item.id}>
          <b className={item.action === 'unlock-failed' ? 'warn' : ''}>{labels[item.action] ?? item.action}{item.target && ` @${item.target}`}</b>
          {item.detail && <p>{item.detail}</p>}
          <time>{formatDateTime(item.createdAt)}</time>
        </li>
      ))}
    </ul>
    <ListEnd {...list} empty={items.length ? '' : 'Nothing has happened yet.'} onMore={loadMore} />
  </>
}

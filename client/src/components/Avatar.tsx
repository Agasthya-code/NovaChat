import type { User } from '../services/types'
import { colorFor, initials } from '../lib/format'

export function Avatar({ user, size = 'normal' }: { user: User; size?: 'small' | 'normal' | 'large' }) {
  return (
    <span className={`avatar ${colorFor(user.id)} ${size}`}>
      {user.avatar || initials(user.name)}
      {user.online !== undefined && <i className={user.online ? 'online' : ''} />}
    </span>
  )
}

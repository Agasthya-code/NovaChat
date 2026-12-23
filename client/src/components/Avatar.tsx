import type { User } from '../services/types'
import { colorFor, initials } from '../lib/format'

export function Avatar({ user, size = 'normal' }: { user: User; size?: 'small' | 'normal' | 'large' }) {
  return (
    <span className={`avatar ${colorFor(user.id)} ${size}`}>
      {user.avatar || initials(user.name)}
      <i className={user.online ? 'online' : ''} />
    </span>
  )
}

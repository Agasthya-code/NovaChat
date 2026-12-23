import { useState } from 'react'
import { TEAM, TEAM_EXPLAINED } from '../lib/brand'
import { errorText, type Request } from '../services/api'
import type { User } from '../services/types'
import { Switch } from './Switch'

interface Props {
  user: User
  request: Request
  notify: (text: string) => void
  onUserChange: (user: User) => void
}

/** One decimal is about 11 km, so the exact place never leaves this device. */
const round = (value: number) => Math.round(value * 10) / 10

/** Off until the person switches it on. Switching it off deletes the place from the server. */
export function LocationChoice({ user, request, notify, onUserChange }: Props) {
  const [busy, setBusy] = useState(false)

  const save = async (options: RequestInit, done: string) => {
    try {
      onUserChange((await request<{ user: User }>('/users/me/location', options)).user)
      notify(done)
    } catch (problem) { notify(errorText(problem, 'The setting was not changed.')) }
    finally { setBusy(false) }
  }

  const change = (share: boolean) => {
    setBusy(true)
    if (!share) return void save({ method: 'DELETE' }, 'Your area is deleted and no longer shared.')
    if (!('geolocation' in navigator)) { setBusy(false); return notify('This browser cannot share a location.') }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => void save({ method: 'PUT', body: JSON.stringify({ latitude: round(coords.latitude), longitude: round(coords.longitude) }) }, `Thank you. Your approximate area is shared with ${TEAM}.`),
      () => { setBusy(false); notify('Your browser did not give a location, so nothing was shared.') },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 3_600_000 },
    )
  }

  return (
    <section className="storage">
      <div className="list-heading">
        <h3>Share my approximate area</h3>
        <Switch label="Share my approximate area" checked={Boolean(user.sharesLocation)} disabled={busy} onChange={change} />
      </div>
      <p>{TEAM_EXPLAINED}, then sees your approximate area next to your account, to learn where NovaChat is used and improve it. It is your choice, and NovaChat works the same without it.</p>
      <p>It is saved once, when you switch it on, and is rounded to about 11 km. Other users never see it. Switch it off and it is deleted.</p>
    </section>
  )
}

import { useState, type FormEvent } from 'react'
import { Switch } from '../components/Switch'
import { errorText, type Request } from '../services/api'
import type { SiteSettings } from '../services/types'

interface Props {
  request: Request
  notify: (text: string) => void
  site: SiteSettings
  onSiteChange: (site: SiteSettings) => void
}

export function SiteControls({ request, notify, site, onSiteChange }: Props) {
  const [announcement, setAnnouncement] = useState(site.announcement)
  const [busy, setBusy] = useState(false)

  const save = async (changes: Partial<SiteSettings>, done: string) => {
    setBusy(true)
    try {
      const result = await request<{ site: SiteSettings }>('/admin/settings', { method: 'PATCH', body: JSON.stringify(changes) })
      onSiteChange(result.site)
      notify(done)
      return true
    } catch (problem) { notify(errorText(problem, 'The setting was not changed.')); return false }
    finally { setBusy(false) }
  }

  const setPaused = (paused: boolean) => {
    if (paused && !window.confirm('Pause NovaChat? Everyone except you is disconnected at once and sees a "paused" page until you switch it back on.')) return
    void save({ paused }, paused ? 'NovaChat is paused.' : 'NovaChat is open again.')
  }
  const publish = (event: FormEvent) => { event.preventDefault(); void save({ announcement }, announcement.trim() ? 'Your announcement is visible to everyone.' : 'The announcement is removed.') }
  const remove = async () => { if (await save({ announcement: '' }, 'The announcement is removed.')) setAnnouncement('') }

  return <>
    <section className="panel">
      <div className="card-row">
        <div><h2>New accounts</h2><p>{site.signupsOpen ? 'Anyone can create an account.' : 'Nobody can create an account. People who have one can still sign in.'}</p></div>
        <Switch label="Allow new accounts" checked={site.signupsOpen} disabled={busy} onChange={open => void save({ signupsOpen: open }, open ? 'New accounts are open.' : 'New accounts are closed.')} />
      </div>
    </section>
    <section className="panel">
      <div className="card-row">
        <div><h2>Pause NovaChat</h2><p>{site.paused ? 'Paused. Only you can use NovaChat.' : 'For emergencies or maintenance. Nobody is signed out and nothing is deleted.'}</p></div>
        <Switch label="Pause NovaChat" checked={site.paused} disabled={busy} onChange={setPaused} />
      </div>
    </section>
    <form className="panel form" onSubmit={publish}>
      <h2>Announcement</h2>
      <p>A short text at the top of the page, also for visitors who are not signed in.</p>
      <label htmlFor="announcement">Text</label>
      <textarea id="announcement" rows={2} value={announcement} onChange={event => setAnnouncement(event.target.value)} maxLength={200} />
      <span className="form-hint">{announcement.length} of 200</span>
      <div className="card-actions">
        <button className="small-button" disabled={busy || announcement.trim() === site.announcement}>Publish</button>
        {site.announcement && <button type="button" className="small-button" disabled={busy} onClick={() => void remove()}>Remove</button>}
      </div>
    </form>
  </>
}

import type { KeepMode } from '../lib/deviceStore'

interface Props {
  mode: KeepMode
  onChange: (mode: KeepMode) => void
  onClearAll: () => void
}

/** The dashboard setting that decides what stays on this device. */
export function ChatStorage({ mode, onChange, onClearAll }: Props) {
  const saving = mode === 'save'
  const toggle = () => {
    if (saving && !window.confirm('Delete the chats saved on this device? You can still see them until you close or refresh the page.')) return
    onChange(saving ? 'clear' : 'save')
  }
  const clearAll = () => { if (window.confirm('Delete all your chat messages from this device now? This cannot be undone.')) onClearAll() }
  return (
    <section className="storage">
      <div className="list-heading">
        <h3 id="keep-chats">Save chats on this device</h3>
        <button type="button" role="switch" aria-checked={saving} aria-labelledby="keep-chats" className="switch" onClick={toggle}><i /></button>
      </div>
      <p>{saving
        ? 'Your chats stay in this browser, also after you log out. Turn this off on a shared computer.'
        : 'Chats are cleared every time you close or refresh the page. Unread messages stay until you read them.'}</p>
      <p>The server keeps a message only until it is delivered. Your chats do not show on your other devices, and clearing your browser data deletes them. Other people decide this for their own copy.</p>
      <button className="small-button danger" onClick={clearAll}>Clear all chats now</button>
    </section>
  )
}

import { useState } from 'react'
import { Megaphone, X } from 'lucide-react'

const HIDDEN_KEY = 'novachat-hidden-announcement'

/** The owner's message to everyone. Closing it hides this text for good, but a new one shows again. */
export function Announcement({ text }: { text: string }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN_KEY))
  if (!text || hidden === text) return null
  const hide = () => { localStorage.setItem(HIDDEN_KEY, text); setHidden(text) }
  return (
    <div className="announcement" role="status">
      <Megaphone size={16} />
      <span>{text}</span>
      <button className="icon-button" onClick={hide} aria-label="Close announcement"><X size={16} /></button>
    </div>
  )
}

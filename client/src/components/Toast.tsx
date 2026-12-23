import { useEffect, useRef } from 'react'
import { Info, X } from 'lucide-react'

export function Toast({ text, onClose }: { text: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  // As a popover, the message is drawn above an open dialog instead of behind it.
  useEffect(() => { ref.current?.showPopover?.() }, [])
  return (
    <div className="toast" role="status" popover="manual" ref={ref}>
      <span className="toast-icon"><Info size={14} /></span>{text}
      <button onClick={onClose} aria-label="Dismiss notification"><X size={15} /></button>
    </div>
  )
}

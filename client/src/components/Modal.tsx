import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

interface Props {
  title: string
  className?: string
  onClose: () => void
  children: ReactNode
}

/** The shared frame for every pop-up window. */
export function Modal({ title, className = '', onClose, children }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  // showModal() gives us Esc to close, keyboard focus kept inside the dialog,
  // and focus returned to where it was. The browser does this work for us.
  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    // showModal() would focus the Close button first; a marked field is more useful.
    dialog?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className={`modal ${className}`}
      aria-label={title}
      onCancel={event => { event.preventDefault(); onClose() }}
      onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <div className="modal-body">
        <button className="icon-button modal-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}

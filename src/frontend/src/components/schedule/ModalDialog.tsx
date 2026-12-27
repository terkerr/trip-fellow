import { useEffect, useRef, type ReactNode } from "react"
import { X } from "lucide-react"

interface ModalDialogProps {
  title: string
  eyebrow: string
  titleId?: string
  maxWidth?: string
  onClose: () => void
  children: ReactNode
}

export function ModalDialog({
  title,
  eyebrow,
  titleId,
  maxWidth,
  onClose,
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    const previous = document.activeElement as HTMLElement | null
    if (dialog && !dialog.open) {
      dialog.showModal()
    }
    return () => {
      if (dialog?.open) {
        dialog.close()
      }
      previous?.focus()
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      style={maxWidth ? { maxWidth } : undefined}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose()
      }}
    >
      <div className="modal-header">
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <h2 id={titleId}>{title}</h2>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>
      {children}
    </dialog>
  )
}

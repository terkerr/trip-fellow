import { useEffect, useId, useRef, type ReactNode } from "react"
import { ArrowLeft, X } from "lucide-react"

interface ModalDialogProps {
  title: string
  eyebrow: string
  titleId?: string
  maxWidth?: string
  onBack?: () => void
  backLabel?: string
  backDisabled?: boolean
  onClose: () => void
  children: ReactNode
}

export function isDialogBackdropEvent(
  dialog: HTMLDialogElement | null,
  e: { target: EventTarget | null; clientX: number; clientY: number },
): boolean {
  if (!dialog || e.target !== dialog) return false
  const rect = dialog.getBoundingClientRect()
  // In non-layout environments (e.g. JSDOM), rect is 0x0; because all dialog
  // content is wrapped in a full-bleed surface div, target === dialog means backdrop.
  if (rect.width === 0 && rect.height === 0) return true
  return (
    e.clientX < rect.left ||
    e.clientX > rect.right ||
    e.clientY < rect.top ||
    e.clientY > rect.bottom
  )
}

export function ModalDialog({
  title,
  eyebrow,
  titleId,
  maxWidth,
  onBack,
  backLabel = "Back",
  backDisabled = false,
  onClose,
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const mouseDownOnBackdropRef = useRef<boolean | null>(null)
  const generatedTitleId = useId()
  const resolvedTitleId = titleId || generatedTitleId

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
      aria-labelledby={resolvedTitleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = isDialogBackdropEvent(
          dialogRef.current,
          e,
        )
      }}
      onClick={(e) => {
        const startedInside = mouseDownOnBackdropRef.current === false
        mouseDownOnBackdropRef.current = null
        if (!startedInside && isDialogBackdropEvent(dialogRef.current, e)) {
          onClose()
        }
      }}
    >
      <div data-testid="modal-surface" className="modal-surface-inner">
        <div className="modal-header">
          <div className="modal-header-main">
            {onBack && (
              <button
                type="button"
                className="icon-btn modal-back-btn"
                aria-label={backLabel}
                title={backLabel}
                disabled={backDisabled}
                onClick={onBack}
              >
                <ArrowLeft size={16} aria-hidden="true" />
              </button>
            )}
            <div className="modal-header-text">
              <span className="eyebrow">{eyebrow}</span>
              <h2 id={resolvedTitleId}>{title}</h2>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

import { useEffect, useRef } from "react"
import { BookOpen, ShieldCheck, Webhook, X } from "lucide-react"

interface DiscordSetupGuideModalProps {
  isOpen: boolean
  onClose: () => void
}

export function DiscordSetupGuideModal({
  isOpen,
  onClose,
}: DiscordSetupGuideModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const mouseDownOnBackdropRef = useRef(false)

  useEffect(() => {
    if (!isOpen) return
    const previous = document.activeElement as HTMLElement | null
    closeButtonRef.current?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      previous?.focus()
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div
      className="notif-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        const startedOnBackdrop = mouseDownOnBackdropRef.current
        mouseDownOnBackdropRef.current = false
        if (startedOnBackdrop && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="notif-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="discord-setup-guide-title"
      >
        <div className="notif-modal-header">
          <div className="notif-modal-title-group">
            <span className="notif-modal-icon" aria-hidden="true">
              <Webhook size={18} />
            </span>
            <div>
              <h2 id="discord-setup-guide-title">
                How to Set Up Discord Alerts
              </h2>
              <p className="muted">
                Connect your trip channel in under two minutes — no bot setup
                required.
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-btn"
            aria-label="Close setup guide"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="notif-modal-body">
          <div className="notif-guide-intro">
            <BookOpen size={16} aria-hidden="true" />
            <div>
              <strong>Why connect Discord?</strong>
              <p>
                Receive real-time, color-coded embeds for trip updates, schedule
                changes, shared expenses and settlements, and Open-Meteo weather
                briefings or severe weather alerts — right inside your group’s
                Discord channel, with zero bot setup required.
              </p>
            </div>
          </div>

          <ol className="notif-guide-steps">
            <li>
              <span className="notif-guide-step-num" aria-hidden="true">
                1
              </span>
              <div>
                <strong>Prepare a Discord Channel</strong>
                <p>
                  Create or pick a text channel in your trip’s Discord server
                  (for example, <code>#trip-alerts</code>).
                </p>
              </div>
            </li>

            <li>
              <span className="notif-guide-step-num" aria-hidden="true">
                2
              </span>
              <div>
                <strong>Create an Incoming Webhook</strong>
                <p>
                  Open <em>Channel Settings</em> (gear icon) →{" "}
                  <em>Integrations</em> → <em>Webhooks</em> →{" "}
                  <em>New Webhook</em> → <em>Copy Webhook URL</em>, then paste
                  it into TripFellow’s <strong>Webhook URL</strong> field.
                </p>
              </div>
            </li>

            <li>
              <span className="notif-guide-step-num" aria-hidden="true">
                3
              </span>
              <div>
                <strong>Share a Server Invite Link (Optional)</strong>
                <p>
                  Right-click your channel or server → <em>Invite People</em> →{" "}
                  <em>(optional)</em> click <em>Edit invite link</em> and set
                  expiration to <em>Never</em> → <em>Copy</em> (
                  <code>https://discord.gg/...</code>), then paste it into{" "}
                  <strong>Server Invite Link</strong> so trip members can join
                  with one click.
                </p>
              </div>
            </li>

            <li>
              <span className="notif-guide-step-num" aria-hidden="true">
                4
              </span>
              <div>
                <strong>Save &amp; Test</strong>
                <p>
                  Click <strong>Save Settings</strong>, then click{" "}
                  <strong>Test Discord</strong> to confirm that TripFellow can
                  deliver embeds to your channel.
                </p>
              </div>
            </li>
          </ol>

          <div className="notif-guide-security">
            <ShieldCheck size={16} aria-hidden="true" />
            <p>
              <strong>Privacy &amp; Security:</strong> Webhook URLs are only
              visible to the Trip Leader. Regular trip members only see whether
              Discord is connected and the optional server invite link.
            </p>
          </div>
        </div>

        <div className="notif-modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  )
}

import { type ReactNode, useState, useRef, useEffect } from 'react'
import { Send } from 'lucide-react'

interface CommentFormProps {
  onSubmit: (body: string) => void
  placeholder?: string
  submitLabel?: string
  onCancel: () => void
  initialBody?: string
  /** A line under the text box, above the buttons. */
  tip?: ReactNode
  /** Adds a "Comment and send" button that saves the comment and sends it to the agent at once. */
  onSubmitAndSend?: (body: string) => void
}

export function CommentForm({ onSubmit, onCancel, placeholder = 'Leave a review comment...', submitLabel = 'Comment', initialBody = '', tip, onSubmitAndSend }: CommentFormProps) {
  const [body, setBody] = useState(initialBody)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  const handleSubmit = () => {
    const trimmed = body.trim()
    if (trimmed) {
      onSubmit(trimmed)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      handleSubmit()
    }
    if (e.key === 'Escape') {
      onCancel()
    }
  }

  // While the form has focus, Tab cycles through the text box and the buttons that save, and
  // nothing else on the page (Esc cancels).
  const formRef = useRef<HTMLDivElement>(null)
  const keepTabInForm = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !formRef.current) return
    const stops = [...formRef.current.querySelectorAll<HTMLElement>('textarea, button[data-tab-stop]:not(:disabled)')]
    const i = stops.indexOf(document.activeElement as HTMLElement)
    e.preventDefault()
    stops[(i + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus()
  }

  return (
    <div className="comment-form" ref={formRef} onKeyDown={keepTabInForm}>
      <textarea
        ref={textareaRef}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        rows={3}
      />
      {tip}
      <div className="comment-form-actions">
        <button className="btn btn-secondary comment-form-cancel" onClick={onCancel} tabIndex={-1}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={handleSubmit} disabled={!body.trim()} data-tab-stop>
          {submitLabel}
        </button>
        {onSubmitAndSend && (
          <button
            className="btn btn-secondary comment-send-agent"
            data-tab-stop
            onClick={() => body.trim() && onSubmitAndSend(body.trim())}
            disabled={!body.trim()}
            title="Save this comment and send it to the agent now, which requests changes. Your other unsent comments stay unsent."
          >
            <Send size={14} /> Comment and send
          </button>
        )}
      </div>
    </div>
  )
}

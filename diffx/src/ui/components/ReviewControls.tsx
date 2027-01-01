import { useEffect, useRef, useState } from 'react'
import { Ban, Check, RotateCcw, RotateCw, Send } from 'lucide-react'
import type { Decision, Review } from '../hooks/useReview'
import { fullTime } from '../utils'

const LABEL = { pending: 'Needs review', approved: 'Approved', changes: 'Changes requested', stale: 'Changed since approval' }

export interface ReviewControlsProps {
  review: Review
  /** Owner comments and replies not yet sent to the agent */
  unsent: number
  /** Open threads where the owner wrote last: without one, Request changes has nothing to send */
  forAgent: number
  onDecide: (decision: Decision) => void
  onCancel: (cancel: boolean) => void
  /** The page shows an older revision than the CR's latest */
  behind: boolean
}

/**
 * The CR's state as a chip, then the decisions: Approve is the one solid button. While changes
 * are requested, comments added after that are sent with "Send to agent", in Request changes' place.
 * When the agent has added a revision since the page loaded, the decisions give way to one Reload
 * button, so nothing is decided on code the page doesn't show. Approve with unsent comments asks
 * first: approving wakes the agent as done, and it would never get them. Request changes needs an
 * open thread where the owner wrote last, so the agent always has something to act on.
 */
export function ReviewControls({ review, unsent, forAgent, onDecide, onCancel, behind }: ReviewControlsProps) {
  const { state, decision, latest } = review
  // which confirm box is open: Approve's "Unsent comments" or Cancel CR's
  const [confirming, setConfirming] = useState<'approve' | 'cancel' | null>(null)
  const confirmRef = useRef<HTMLSpanElement>(null)
  const cancelRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!confirming) return
    const box = confirming === 'approve' ? confirmRef : cancelRef
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setConfirming(null)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [confirming])
  useEffect(() => {
    if (unsent === 0) setConfirming((c) => (c === 'approve' ? null : c))
  }, [unsent])
  if (review.shipped) {
    return (
      <div className="review-controls">
        <span className="review-pill review-pill-shipped" title={`Shipped ${fullTime(Date.parse(review.shipped))}`}>
          <Check size={13} />
          Shipped · rev {decision?.revision ?? latest}
        </span>
      </div>
    )
  }
  if (review.cancelled) {
    return (
      <div className="review-controls">
        <span className="review-pill review-pill-cancelled" title={`Cancelled ${fullTime(Date.parse(review.cancelled))}`}>
          <Ban size={13} />
          Cancelled
        </span>
        <span className="toolbar-sep" />
        <button className="btn btn-sm btn-ghost" onClick={() => onCancel(false)}>
          <RotateCcw size={13} />
          Reopen
        </button>
      </div>
    )
  }
  const text =
    state === 'stale' ? `Approved rev ${decision!.revision}, now rev ${latest}` : state === 'approved' ? `Approved · rev ${decision!.revision}` : LABEL[state]
  const decided = state === 'approved' || state === 'changes' || state === 'stale'
  const title = decided && decision ? `${decision.head.slice(0, 7)} · ${fullTime(Date.parse(decision.at))}` : undefined

  return (
    <div className="review-controls">
      <span className={`review-pill review-pill-${state}`} title={title}>
        {state === 'approved' ? <Check size={13} /> : <span className="review-dot" />}
        {text}
      </span>
      {review.canDecide && <span className="toolbar-sep" />}
      {review.canDecide && behind && (
        <button className="btn btn-sm btn-primary" onClick={() => location.reload()}>
          <RotateCw size={13} />
          Reload to review rev {latest}
        </button>
      )}
      {review.canDecide && !behind && (
        <>
          {state !== 'approved' && (
            <span className="approve-wrap" ref={cancelRef}>
              <button
                className="btn btn-sm review-cancel"
                onClick={() => setConfirming((c) => (c === 'cancel' ? null : 'cancel'))}
                title="Cancel this CR: it leaves review and won't ship"
              >
                <Ban size={13} />
                <span className="review-cancel-label">Cancel CR</span>
              </button>
              {confirming === 'cancel' && (
                <span className="approve-confirm approve-confirm-start" role="dialog" aria-label={`Cancel CR-${review.cr}`}>
                  <span className="approve-confirm-text">
                    CR-{review.cr} leaves review and won't ship. You can reopen it. The agent moves any CRs stacked on it
                    onto its base.
                  </span>
                  <span className="approve-confirm-acts">
                    <button className="btn btn-sm" onClick={() => setConfirming(null)}>
                      Keep it
                    </button>
                    <button className="btn btn-sm btn-danger" onClick={() => { setConfirming(null); onCancel(true) }}>
                      <Ban size={13} />
                      Cancel CR
                    </button>
                  </span>
                </span>
              )}
            </span>
          )}
          {decided && (
            <button className="btn btn-sm btn-ghost" onClick={() => onDecide('clear')}>
              Undo
            </button>
          )}
          {state !== 'changes' && state !== 'approved' && (
            <button
              className="btn btn-sm review-changes"
              disabled={forAgent === 0}
              title={forAgent === 0 ? 'Add a comment for the agent first' : undefined}
              onClick={() => onDecide('changes')}
            >
              Request changes
            </button>
          )}
          {state === 'changes' && unsent > 0 && (
            <button
              className="btn btn-sm review-changes"
              title={`Send the ${unsent === 1 ? 'comment' : `${unsent} comments`} you added since requesting changes`}
              onClick={() => onDecide('send')}
            >
              <Send size={13} />
              Send to agent ({unsent})
            </button>
          )}
          {state !== 'approved' && (
            <span className="approve-wrap" ref={confirmRef}>
              <button
                className="btn btn-sm btn-primary review-approve"
                onClick={() => (unsent > 0 ? setConfirming((c) => (c === 'approve' ? null : 'approve')) : onDecide('approved'))}
              >
                <Check size={14} />
                Approve
              </button>
              {confirming === 'approve' && (
                <span className="approve-confirm" role="dialog" aria-label="Unsent comments">
                  <span className="approve-confirm-text">
                    {unsent === 1 ? '1 comment hasn\'t' : `${unsent} comments haven't`} been sent to the agent. If you approve,
                    the agent won't see {unsent === 1 ? 'it' : 'them'}.
                  </span>
                  <span className="approve-confirm-acts">
                    <button className="btn btn-sm review-changes" onClick={() => { setConfirming(null); onDecide(state === 'changes' ? 'send' : 'changes') }}>
                      <Send size={13} />
                      Send to agent
                    </button>
                    <button className="btn btn-sm btn-primary" onClick={() => { setConfirming(null); onDecide('approved') }}>
                      Approve anyway
                    </button>
                  </span>
                </span>
              )}
            </span>
          )}
        </>
      )}
    </div>
  )
}

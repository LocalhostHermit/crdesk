import { Check, RotateCw, Send } from 'lucide-react'
import type { Decision, Review } from '../hooks/useReview'
import { fullTime } from '../utils'

const LABEL = { pending: 'Needs review', approved: 'Approved', changes: 'Changes requested', stale: 'Changed since approval' }

interface ReviewControlsProps {
  review: Review
  /** Owner comments and replies not yet sent to the agent */
  unsent: number
  onDecide: (decision: Decision) => void
  /** The page shows an older revision than the CR's latest */
  behind: boolean
}

/**
 * The CR's state as a chip, then the decisions: Approve is the one solid button. While changes
 * are requested, comments added after that are sent with "Send to agent", in Request changes' place.
 * When the agent has added a revision since the page loaded, the decisions give way to one Reload
 * button, so nothing is decided on code the page doesn't show.
 */
export function ReviewControls({ review, unsent, onDecide, behind }: ReviewControlsProps) {
  const { state, decision, latest } = review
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
      {review.canDecide && behind && (
        <button className="btn btn-sm btn-primary" onClick={() => location.reload()}>
          <RotateCw size={13} />
          Reload to review rev {latest}
        </button>
      )}
      {review.canDecide && !behind && (
        <>
          {decided && (
            <button className="btn btn-sm btn-ghost" onClick={() => onDecide('clear')}>
              Undo
            </button>
          )}
          {state !== 'changes' && state !== 'approved' && (
            <button className="btn btn-sm review-changes" onClick={() => onDecide('changes')}>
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
            <button className="btn btn-sm btn-primary review-approve" onClick={() => onDecide('approved')}>
              <Check size={14} />
              Approve
            </button>
          )}
        </>
      )}
    </div>
  )
}

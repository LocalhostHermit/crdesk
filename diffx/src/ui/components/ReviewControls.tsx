import type { Decision, Review } from '../hooks/useReview'
import { fullTime } from '../utils'

const LABEL = { pending: 'Not reviewed', approved: 'Approved', changes: 'Changes requested', stale: 'Changed since approval' }

interface ReviewControlsProps {
  review: Review
  onDecide: (decision: Decision) => void
}

export function ReviewControls({ review, onDecide }: ReviewControlsProps) {
  const { state, decision, latest } = review
  const text = state === 'stale'
    ? `Approved rev ${decision!.revision}, now rev ${latest}`
    : `${LABEL[state]} · rev ${latest}`
  const decided = state === 'approved' || state === 'changes' || state === 'stale'
  const title = decided && decision ? `${decision.head.slice(0, 7)} · ${fullTime(Date.parse(decision.at))}` : undefined

  return (
    <div className="review-controls">
      <span className={`review-pill review-pill-${state}`} title={title}>{text}</span>
      {review.canDecide && (
        <>
          {state !== 'approved' && (
            <button className="btn btn-sm review-approve" onClick={() => onDecide('approved')}>Approve</button>
          )}
          {state !== 'changes' && (
            <button className="btn btn-sm review-changes" onClick={() => onDecide('changes')}>Request changes</button>
          )}
          {decided && (
            <button className="btn btn-sm" onClick={() => onDecide('clear')}>Undo</button>
          )}
        </>
      )}
    </div>
  )
}

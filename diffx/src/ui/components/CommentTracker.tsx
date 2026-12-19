import { useState } from 'react'
import {
  MessageSquare,
  CheckCircle2,
  Reply,
  Circle,
  ChevronRight,
  ChevronDown,
} from 'lucide-react'
import type { ReviewComment } from '../../types'
import { TimeAgo } from './TimeAgo'
import { lineRange, truncate, fileName, getCommentStatus, type CommentStatus } from '../utils'

interface CommentTrackerProps {
  comments: ReviewComment[]
  hideResolved?: boolean
  onSelect?: (comment: ReviewComment) => void
  isInDiff?: (comment: ReviewComment) => boolean
  /** Drawn on its old line numbers because a later revision changed its code. */
  isOutdated?: (comment: ReviewComment) => boolean
}



function StatusBadge({ status }: { status: CommentStatus }) {
  switch (status) {
    case 'open':
      return (
        <span className="ct-status ct-status-open" title="Open">
          <Circle size={12} />
        </span>
      )
    case 'replied':
      return (
        <span className="ct-status ct-status-replied" title="Replied">
          <Reply size={12} />
        </span>
      )
    case 'resolved':
      return (
        <span className="ct-status ct-status-resolved" title="Resolved">
          <CheckCircle2 size={12} />
        </span>
      )
  }
}

function Item({ comment, onSelect, gone, outdated }: { comment: ReviewComment; onSelect?: (comment: ReviewComment) => void; gone?: boolean; outdated?: boolean }) {
  const status = getCommentStatus(comment)
  const content = (
    <>
      <div className="ct-item-header">
        <StatusBadge status={status} />
        <span className="ct-item-file" title={comment.filePath}>
          {fileName(comment.filePath)}:{lineRange(comment)}
        </span>
        {outdated && (
          <span className="ct-item-gone" title="A later revision deleted the code this comment was on">
            outdated
          </span>
        )}
        {gone && (
          <span className="ct-item-gone" title="Its line isn't in this diff any more: a later revision changed it">
            not in this diff
          </span>
        )}
        <TimeAgo className="ct-item-time" timestamp={comment.createdAt} />
      </div>
      <div className="ct-item-body">{truncate(comment.body, 80)}</div>
    </>
  )
  return (
    <li className={`ct-item ${status === 'resolved' ? 'ct-item-resolved' : ''}`}>
      {onSelect ? (
        <a
          href={`#comment-${comment.id}`}
          className="ct-item-link"
          onClick={(e) => {
            e.preventDefault()
            onSelect(comment)
          }}
        >
          {content}
        </a>
      ) : (
        <div className="ct-item-link ct-item-static" title="Hidden in the diff: Settings → Hide resolved comments">
          {content}
        </div>
      )}
    </li>
  )
}

export function CommentTracker({ comments, hideResolved, onSelect, isInDiff, isOutdated }: CommentTrackerProps) {
  const [showResolved, setShowResolved] = useState(false)
  if (comments.length === 0) return null

  const sorted = [...comments].sort((a, b) => b.createdAt - a.createdAt)
  const active = sorted.filter((c) => getCommentStatus(c) !== 'resolved')
  const resolved = sorted.filter((c) => getCommentStatus(c) === 'resolved')

  const openCount = active.filter((c) => getCommentStatus(c) === 'open').length
  const repliedCount = active.length - openCount

  return (
    <div className="ct">
      <div className="ct-header">
        <MessageSquare size={14} />
        <span className="ct-title">Comments</span>
        <span className="ct-counts">
          {openCount > 0 && <span className="ct-count ct-count-open">{openCount} open</span>}
          {repliedCount > 0 && <span className="ct-count ct-count-replied">{repliedCount} replied</span>}
          {resolved.length > 0 && <span className="ct-count ct-count-resolved">{resolved.length} resolved</span>}
        </span>
      </div>
      <ul className="ct-list">
        {active.map((comment) => (
          <Item key={comment.id} comment={comment} onSelect={onSelect} gone={isInDiff ? !isInDiff(comment) : false} outdated={isOutdated?.(comment)} />
        ))}
      </ul>
      {resolved.length > 0 && (
        <>
          <button className="ct-group" onClick={() => setShowResolved((v) => !v)} aria-expanded={showResolved}>
            {showResolved ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            Resolved ({resolved.length})
          </button>
          {showResolved && (
            <ul className="ct-list">
              {resolved.map((comment) => (
                <Item key={comment.id} comment={comment} onSelect={hideResolved ? undefined : onSelect} gone={isInDiff ? !isInDiff(comment) : false} outdated={isOutdated?.(comment)} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

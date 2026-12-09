import {
  MessageSquare,
  CheckCircle2,
  Reply,
  Circle,
} from 'lucide-react'
import type { ReviewComment } from '../../types'
import { TimeAgo } from './TimeAgo'
import { lineRange, truncate, fileName, getCommentStatus, type CommentStatus } from '../utils'

interface CommentTrackerProps {
  comments: ReviewComment[]
  hideResolved?: boolean
  onSelect?: (comment: ReviewComment) => void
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

export function CommentTracker({ comments, hideResolved, onSelect }: CommentTrackerProps) {
  if (comments.length === 0) return null

  const sorted = [...comments].sort((a, b) => b.createdAt - a.createdAt)

  const openCount = sorted.filter((c) => getCommentStatus(c) === 'open').length
  const repliedCount = sorted.filter((c) => getCommentStatus(c) === 'replied').length
  const resolvedCount = sorted.filter((c) => getCommentStatus(c) === 'resolved').length

  return (
    <div className="ct">
      <div className="ct-header">
        <MessageSquare size={14} />
        <span className="ct-title">Comments</span>
        <span className="ct-counts">
          {openCount > 0 && <span className="ct-count ct-count-open">{openCount} open</span>}
          {repliedCount > 0 && <span className="ct-count ct-count-replied">{repliedCount} replied</span>}
          {resolvedCount > 0 && <span className="ct-count ct-count-resolved">{resolvedCount} resolved</span>}
        </span>
      </div>
      <ul className="ct-list">
        {sorted.filter((c) => !hideResolved || getCommentStatus(c) !== 'resolved').map((comment) => {
          const status = getCommentStatus(comment)
          return (
            <li
              key={comment.id}
              className={`ct-item ${status === 'resolved' ? 'ct-item-resolved' : ''}`}
            >
              <a
                href={`#comment-${comment.id}`}
                className="ct-item-link"
                onClick={onSelect && ((e) => {
                  e.preventDefault()
                  onSelect(comment)
                })}
              >
                <div className="ct-item-header">
                  <StatusBadge status={status} />
                  <span className="ct-item-file" title={comment.filePath}>
                    {fileName(comment.filePath)}:{lineRange(comment)}
                  </span>
                  <TimeAgo className="ct-item-time" timestamp={comment.createdAt} />
                </div>
                <div className="ct-item-body">{truncate(comment.body, 80)}</div>
              </a>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

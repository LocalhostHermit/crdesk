import { useState, useEffect } from 'react'
import { UserCircle, CheckCircle2, Bot } from 'lucide-react'
import type { ReviewComment } from '../../types'
import { TimeAgo } from './TimeAgo'
import { lineRange } from '../utils'
import { CommentForm } from './CommentForm'
import { canEdit } from '../../editable'

interface CommentBubbleProps {
  comment: ReviewComment
  onDelete: (id: string) => void
  onReply: (id: string, body: string) => void
  onResolve: (id: string) => void
  onReopen: (id: string) => void
  onEdit: (id: string, body: string, replyId?: string) => void
}

export function CommentBubble({ comment, onDelete, onReply, onResolve, onReopen, onEdit }: CommentBubbleProps) {
  const [, setTick] = useState(0)
  const [replying, setReplying] = useState(false)
  // The comment's own id while editing it, a reply's id while editing that reply.
  const [editing, setEditing] = useState<string | null>(null)
  const isResolved = comment.status === 'resolved'

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 30000)
    return () => clearInterval(timer)
  }, [])

  return (
    <div className={`comment-bubble ${isResolved ? 'comment-resolved' : ''}`} id={`comment-${comment.id}`}>
      <div className="comment-bubble-header">
        <UserCircle size={18} className="comment-bubble-avatar" />
        <span className="comment-bubble-time">
          <TimeAgo className="" timestamp={comment.createdAt} />
          {comment.editedAt && ' · edited'}
        </span>
        {comment.startLineNumber && (
          <span className="comment-bubble-time">lines {lineRange(comment)}</span>
        )}
        {isResolved && (
          <span className="comment-bubble-resolved">
            <CheckCircle2 size={14} />
            Resolved
          </span>
        )}
        {!isResolved && (
          <button
            className="comment-bubble-delete"
            onClick={() => onDelete(comment.id)}
            title="Delete comment"
          >
            &times;
          </button>
        )}
      </div>
      {editing === comment.id ? (
        <CommentForm
          initialBody={comment.body}
          submitLabel="Save"
          onSubmit={(body) => {
            onEdit(comment.id, body)
            setEditing(null)
          }}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div className="comment-bubble-body">{comment.body}</div>
      )}
      {comment.replies?.length > 0 && (
        <div className="comment-replies">
          {comment.replies.map((reply) => (
            <div key={reply.id} className="comment-reply">
              <div className="comment-reply-header">
                {reply.author === 'user' ? (
                  <UserCircle size={16} className="comment-reply-avatar comment-reply-avatar-user" />
                ) : (
                  <Bot size={16} className="comment-reply-avatar" />
                )}
                <span className="comment-bubble-time">
                  <TimeAgo className="" timestamp={reply.createdAt} />
                  {reply.editedAt && ' · edited'}
                </span>
                {!isResolved && editing === null && canEdit(comment, reply.id) && (
                  <button className="comment-reply-edit" onClick={() => setEditing(reply.id)}>
                    Edit
                  </button>
                )}
              </div>
              {editing === reply.id ? (
                <CommentForm
                  initialBody={reply.body}
                  submitLabel="Save"
                  onSubmit={(body) => {
                    onEdit(comment.id, body, reply.id)
                    setEditing(null)
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <div className="comment-reply-body">{reply.body}</div>
              )}
            </div>
          ))}
        </div>
      )}
      {isResolved ? (
        <div className="comment-bubble-actions">
          <button className="comment-bubble-action" onClick={() => onReopen(comment.id)}>
            Reopen
          </button>
        </div>
      ) : replying ? (
        <CommentForm
          placeholder="Reply..."
          submitLabel="Reply"
          onSubmit={(body) => {
            onReply(comment.id, body)
            setReplying(false)
          }}
          onCancel={() => setReplying(false)}
        />
      ) : (
        <div className="comment-bubble-actions">
          <button className="comment-bubble-action" onClick={() => setReplying(true)}>
            Reply
          </button>
          {editing === null && canEdit(comment) && (
            <button className="comment-bubble-action" onClick={() => setEditing(comment.id)}>
              Edit
            </button>
          )}
          <button className="comment-bubble-action" onClick={() => onResolve(comment.id)}>
            Resolve
          </button>
        </div>
      )}
    </div>
  )
}

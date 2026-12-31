import { useState, useEffect, useContext, type ReactNode } from 'react'
import { Bot, CheckCircle2, PencilLine, RotateCcw, Send, Trash2, User } from 'lucide-react'
import type { ReviewComment } from '../../types'
import { TimeAgo } from './TimeAgo'
import { lineRange } from '../utils'
import { CommentForm } from './CommentForm'
import { canDelete, canEdit } from '../../editable'
import { SentAt, ThreadSent, answeredAt, sentFor, unsent } from '../sent'
import type { PlacedComment } from '../commentPlacement'

interface CommentBubbleProps {
  comment: ReviewComment
  onDelete: (id: string, replyId?: string) => void
  onReply: (id: string, body: string) => void
  onResolve: (id: string) => void
  onReopen: (id: string) => void
  onEdit: (id: string, body: string, replyId?: string) => void
}

/** Who wrote a message: a tinted tile with a person (you) or a robot (the agent). */
export function Author({ agent }: { agent: boolean }) {
  return agent ? (
    <span className="thread-author thread-author-agent" title="Agent">
      <Bot size={14} />
    </span>
  ) : (
    <span className="thread-author thread-author-you" title="You">
      <User size={14} />
    </span>
  )
}

function IconButton({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button className="thread-icon" onClick={onClick} title={title} aria-label={title}>
      {children}
    </button>
  )
}

/** A one-line reply box that grows as you type; Enter sends, Shift+Enter adds a line. */
export function ReplyBox({ onSend, placeholder = 'Reply…' }: { onSend: (body: string) => void; placeholder?: string }) {
  const [body, setBody] = useState('')
  const send = () => {
    const trimmed = body.trim()
    if (!trimmed) return
    onSend(trimmed)
    setBody('')
  }
  return (
    <div className="thread-reply">
      <textarea
        value={body}
        rows={1}
        placeholder={placeholder}
        onChange={(e) => {
          setBody(e.target.value)
          e.target.style.height = 'auto'
          e.target.style.height = `${e.target.scrollHeight}px`
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            send()
          }
          if (e.key === 'Escape') setBody('')
        }}
      />
      <button className="thread-send" onClick={send} disabled={!body.trim()} title="Send reply" aria-label="Send reply">
        <Send size={15} />
      </button>
    </div>
  )
}

export function CommentBubble({ comment, onDelete, onReply, onResolve, onReopen, onEdit }: CommentBubbleProps) {
  const [, setTick] = useState(0)
  // The comment's own id while editing it, a reply's id while editing that reply.
  const [editing, setEditing] = useState<string | null>(null)
  const isResolved = comment.status === 'resolved'

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 30000)
    return () => clearInterval(timer)
  }, [])

  // when this thread was last sent: with all the owner's comments, or on its own
  const sentAt = sentFor(useContext(SentAt), useContext(ThreadSent), comment.id)
  const range = lineRange(comment)
  const message = (id: string, agent: boolean, body: string, createdAt: number, edited: boolean, editable: boolean, replyId?: string) => (
    <div className="thread-msg" key={id}>
      <div className="thread-msg-h">
        <Author agent={agent} />
        <span className="thread-time">
          <TimeAgo className="" timestamp={createdAt} />
          {edited && ' · edited'}
        </span>
        {!agent && !isResolved && sentAt !== undefined && unsent(createdAt, sentAt, answeredAt(comment)) && (
          <span className="thread-unsent" title="Request changes, or Send to agent, sends it">Not sent to the agent yet</span>
        )}
        {editable && editing === null && (
          <span className="thread-acts">
            <IconButton title="Edit" onClick={() => setEditing(id)}>
              <PencilLine size={14} />
            </IconButton>
            {replyId !== undefined && canDelete(comment, replyId, sentAt) && (
              <IconButton title="Delete reply" onClick={() => onDelete(comment.id, replyId)}>
                <Trash2 size={14} />
              </IconButton>
            )}
          </span>
        )}
      </div>
      {editing === id ? (
        <CommentForm
          initialBody={body}
          submitLabel="Save"
          onSubmit={(text) => {
            onEdit(comment.id, text, replyId)
            setEditing(null)
          }}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div className="thread-body">{body}</div>
      )}
    </div>
  )

  return (
    <div className={`comment-bubble thread ${isResolved ? 'comment-resolved' : ''}`} id={`comment-${comment.id}`}>
      <div className="thread-h">
        <span>
          {range.includes('–') ? `Lines ${range}` : `Line ${range}`}
          {(comment as PlacedComment).outdated && (
            <span className="thread-outdated" title="A later revision deleted the code this comment was on">Outdated</span>
          )}
          {(comment as PlacedComment).changed && (
            <span className="thread-changed" title="A later revision rewrote these lines; the thread is on the lines that replaced them">
              Changed
            </span>
          )}
        </span>
        <span className="thread-acts">
          {isResolved ? (
            <>
              <span className="thread-resolved">
                <CheckCircle2 size={13} />
                Resolved
              </span>
              <IconButton title="Reopen" onClick={() => onReopen(comment.id)}>
                <RotateCcw size={14} />
              </IconButton>
            </>
          ) : (
            <>
              <IconButton title="Resolve" onClick={() => onResolve(comment.id)}>
                <CheckCircle2 size={15} />
              </IconButton>
              {canDelete(comment, undefined, sentAt) && (
                <IconButton title="Delete" onClick={() => onDelete(comment.id)}>
                  <Trash2 size={14} />
                </IconButton>
              )}
            </>
          )}
        </span>
      </div>
      {message(comment.id, false, comment.body, comment.createdAt, !!comment.editedAt, !isResolved && canEdit(comment))}
      {comment.replies?.map((reply) =>
        message(reply.id, reply.author !== 'user', reply.body, reply.createdAt, !!reply.editedAt, !isResolved && canEdit(comment, reply.id), reply.id),
      )}
      {!isResolved && editing === null && <ReplyBox onSend={(body) => onReply(comment.id, body)} />}
    </div>
  )
}

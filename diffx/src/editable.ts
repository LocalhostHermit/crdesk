import type { ReviewComment } from './types'

/**
 * The owner can edit their comment, or one of their own replies, until the agent has replied
 * after it.
 */
export function canEdit(comment: ReviewComment, replyId?: string): boolean {
  let after = 0
  if (replyId !== undefined) {
    const index = comment.replies.findIndex((r) => r.id === replyId)
    if (index < 0 || comment.replies[index].author !== 'user') return false
    after = index + 1
  }
  return !comment.replies.slice(after).some((r) => r.author !== 'user')
}

/**
 * The owner can delete their comment while it has no replies, or one of their own replies while
 * they could still edit it, as long as the agent hasn't been sent it. `sentAt` is when the owner's
 * comments were last sent (ms), null if never, undefined where nothing is sent (plain diffx).
 */
export function canDelete(comment: ReviewComment, replyId: string | undefined, sentAt: number | null | undefined): boolean {
  const unsent = (createdAt: number) => sentAt === undefined || sentAt === null || createdAt > sentAt
  if (replyId === undefined) return comment.replies.length === 0 && unsent(comment.createdAt)
  const reply = comment.replies.find((r) => r.id === replyId)
  return !!reply && canEdit(comment, replyId) && unsent(reply.createdAt)
}

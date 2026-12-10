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

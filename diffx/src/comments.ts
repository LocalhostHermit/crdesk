import type { ReviewComment, CommentReply } from './types.js'

export interface CommentStore {
  getAll(): Promise<ReviewComment[]>
  add(comment: ReviewComment): Promise<ReviewComment>
  update(id: string, fields: { body?: string; status?: ReviewComment['status']; editedAt?: number }): Promise<ReviewComment | null>
  remove(id: string): Promise<boolean>
  addReply(commentId: string, reply: CommentReply): Promise<ReviewComment | null>
  editReply(commentId: string, replyId: string, body: string, editedAt: number): Promise<ReviewComment | null>
  removeReply(commentId: string, replyId: string): Promise<ReviewComment | null>
}

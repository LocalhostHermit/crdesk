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

export class InMemoryCommentStore implements CommentStore {
  private comments: ReviewComment[] = []

  async getAll(): Promise<ReviewComment[]> {
    return this.comments
  }

  async add(comment: ReviewComment): Promise<ReviewComment> {
    this.comments.push(comment)
    return comment
  }

  async update(id: string, fields: { body?: string; status?: ReviewComment['status']; editedAt?: number }): Promise<ReviewComment | null> {
    const comment = this.comments.find((c) => c.id === id)
    if (!comment) return null
    if (fields.body !== undefined) comment.body = fields.body
    if (fields.status !== undefined) comment.status = fields.status
    if (fields.editedAt !== undefined) comment.editedAt = fields.editedAt
    return comment
  }

  async remove(id: string): Promise<boolean> {
    const index = this.comments.findIndex((c) => c.id === id)
    if (index === -1) return false
    this.comments.splice(index, 1)
    return true
  }

  async addReply(commentId: string, reply: CommentReply): Promise<ReviewComment | null> {
    const comment = this.comments.find((c) => c.id === commentId)
    if (!comment) return null
    comment.replies.push(reply)
    return comment
  }

  async editReply(commentId: string, replyId: string, body: string, editedAt: number): Promise<ReviewComment | null> {
    const reply = this.comments.find((c) => c.id === commentId)?.replies.find((r) => r.id === replyId)
    if (!reply) return null
    reply.body = body
    reply.editedAt = editedAt
    return this.comments.find((c) => c.id === commentId) ?? null
  }

  async removeReply(commentId: string, replyId: string): Promise<ReviewComment | null> {
    const comment = this.comments.find((c) => c.id === commentId)
    const index = comment?.replies.findIndex((r) => r.id === replyId) ?? -1
    if (!comment || index < 0) return null
    comment.replies.splice(index, 1)
    return comment
  }
}

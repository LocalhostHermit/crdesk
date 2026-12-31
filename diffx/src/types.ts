export interface CommentReply {
  id: string
  body: string
  createdAt: number
  editedAt?: number
  author?: 'user' | 'agent'
}

export interface ReviewComment {
  id: string
  filePath: string
  side: 'deletions' | 'additions'
  lineNumber: number
  startLineNumber?: number
  startSide?: 'deletions' | 'additions'
  lineContent: string
  body: string
  status: 'open' | 'resolved'
  createdAt: number
  editedAt?: number
  replies: CommentReply[]
}

/** The diff layout: side by side or one column. */
export type DiffStyle = 'split' | 'unified'

/** A binary file in the diff, shown as an image or a note instead of lines. */
export interface BinaryFileInfo {
  path: string
  type: 'added' | 'deleted' | 'changed' | 'untracked'
}

/** What the page does with comments, for every view that shows them. */
export interface CommentActions {
  /** Saves a new comment; resolves to it once the hub has it. */
  onAddComment: (filePath: string, side: ReviewComment['side'], lineNumber: number, lineContent: string, body: string, startLineNumber?: number, startSide?: ReviewComment['side']) => Promise<ReviewComment>
  onDeleteComment: (id: string, replyId?: string) => void
  onReplyComment: (id: string, body: string) => void
  onResolveComment: (id: string) => void
  onReopenComment: (id: string) => void
  onEditComment: (id: string, body: string, replyId?: string) => void
}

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

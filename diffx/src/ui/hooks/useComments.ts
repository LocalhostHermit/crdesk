import { useCallback, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { DiffLineAnnotation } from '@pierre/diffs'
import type { ReviewComment } from '../../types'
import { copyText, lineRange } from '../utils'
import { PAGE_HEADER } from '../../page-header'

const COMMENTS_KEY = ['comments']

async function fetchComments(): Promise<ReviewComment[]> {
  const res = await fetch('api/comments', { headers: PAGE_HEADER })
  return res.json()
}

export function useComments() {
  const queryClient = useQueryClient()
  const { data: comments = [] } = useQuery({ queryKey: COMMENTS_KEY, queryFn: fetchComments, refetchInterval: 3000 })

  const addMutation = useMutation({
    mutationFn: async (params: { filePath: string; side: 'deletions' | 'additions'; lineNumber: number; startLineNumber?: number; startSide?: 'deletions' | 'additions'; lineContent: string; body: string }) => {
      const res = await fetch('api/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      })
      return res.json() as Promise<ReviewComment>
    },
    onSuccess: (comment) => {
      queryClient.setQueryData<ReviewComment[]>(COMMENTS_KEY, (prev = []) => [...prev, comment])
    },
  })

  const removeMutation = useMutation({
    mutationFn: async ({ id, replyId }: { id: string; replyId?: string }) => {
      const res = await fetch(replyId ? `api/comments/${id}/replies/${replyId}` : `api/comments/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        alert(body.error ?? `Delete failed (${res.status})`)
        await queryClient.invalidateQueries({ queryKey: COMMENTS_KEY })
        return null
      }
      return { id, replyId }
    },
    onSuccess: (removed) => {
      if (!removed) return
      queryClient.setQueryData<ReviewComment[]>(COMMENTS_KEY, (prev = []) =>
        removed.replyId
          ? prev.map((c) => (c.id === removed.id ? { ...c, replies: c.replies.filter((r) => r.id !== removed.replyId) } : c))
          : prev.filter((c) => c.id !== removed.id),
      )
    },
  })

  const editMutation = useMutation({
    mutationFn: async ({ id, body, status }: { id: string; body?: string; status?: ReviewComment['status'] }) => {
      const res = await fetch(`api/comments/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, status }),
      })
      return res.json() as Promise<ReviewComment>
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<ReviewComment[]>(COMMENTS_KEY, (prev = []) =>
        prev.map((c) => (c.id === updated.id ? updated : c)),
      )
    },
  })

  const replyMutation = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: string }) => {
      const res = await fetch(`api/comments/${id}/replies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, author: 'user' }),
      })
      return res.json() as Promise<ReviewComment>
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<ReviewComment[]>(COMMENTS_KEY, (prev = []) =>
        prev.map((c) => (c.id === updated.id ? updated : c)),
      )
    },
  })

  const addComment = useCallback(
    (filePath: string, side: 'deletions' | 'additions', lineNumber: number, lineContent: string, body: string, startLineNumber?: number, startSide?: 'deletions' | 'additions') => {
      addMutation.mutate({ filePath, side, lineNumber, startLineNumber, startSide, lineContent, body })
    },
    [addMutation],
  )

  const removeComment = useCallback(
    (id: string, replyId?: string) => {
      removeMutation.mutate({ id, replyId })
    },
    [removeMutation],
  )

  const editReplyMutation = useMutation({
    mutationFn: async ({ id, replyId, body }: { id: string; replyId: string; body: string }) => {
      const res = await fetch(`api/comments/${id}/replies/${replyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body }),
      })
      return res.json() as Promise<ReviewComment>
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<ReviewComment[]>(COMMENTS_KEY, (prev = []) =>
        prev.map((c) => (c.id === updated.id ? updated : c)),
      )
    },
  })

  const editComment = useCallback(
    (id: string, body: string, replyId?: string) => {
      if (replyId) editReplyMutation.mutate({ id, replyId, body })
      else editMutation.mutate({ id, body })
    },
    [editMutation, editReplyMutation],
  )

  const resolveComment = useCallback(
    (id: string) => {
      editMutation.mutate({ id, status: 'resolved' })
    },
    [editMutation],
  )

  const reopenComment = useCallback(
    (id: string) => {
      editMutation.mutate({ id, status: 'open' })
    },
    [editMutation],
  )

  const replyToComment = useCallback(
    (id: string, body: string) => {
      replyMutation.mutate({ id, body })
    },
    [replyMutation],
  )

  const formatAllComments = useCallback((): string => {
    if (comments.length === 0) return ''

    const grouped = new Map<string, ReviewComment[]>()
    for (const comment of comments) {
      const list = grouped.get(comment.filePath) ?? []
      list.push(comment)
      grouped.set(comment.filePath, list)
    }

    const lines: string[] = ['<code-review-comments>']
    for (const [filePath, fileComments] of grouped) {
      lines.push(`<file path="${filePath}">`)
      for (const comment of fileComments) {
        const range = lineRange(comment, '-')
        lines.push(`<comment line="${range}">`)
        // A block spanning removed and added lines already marks each line with - / + / space.
        const prefix = comment.side === 'additions' ? '+ ' : '- '
        lines.push(`<code>${comment.startSide ? comment.lineContent : comment.lineContent.split('\n').map((l) => prefix + l).join('\n')}</code>`)
        lines.push(comment.body)
        lines.push('</comment>')
      }
      lines.push('</file>')
    }
    lines.push('</code-review-comments>')

    return lines.join('\n')
  }, [comments])

  const getAnnotationsForFile = useCallback(
    (filePath: string): DiffLineAnnotation<ReviewComment>[] => {
      return comments
        .filter((c) => c.filePath === filePath)
        .map((c) => ({
          side: c.side,
          lineNumber: c.lineNumber,
          metadata: c,
        }))
    },
    [comments],
  )

  const copyAllComments = useCallback(async () => {
    const text = formatAllComments()
    await copyText(text)
  }, [formatAllComments])

  return {
    comments,
    addComment,
    removeComment,
    editComment,
    resolveComment,
    reopenComment,
    replyToComment,
    getAnnotationsForFile,
    formatAllComments,
    copyAllComments,
  }
}

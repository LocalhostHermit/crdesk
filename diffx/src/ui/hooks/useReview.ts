import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

export type ReviewState = 'pending' | 'approved' | 'stale' | 'changes'
export type Decision = 'approved' | 'changes' | 'send' | 'thread' | 'clear'

export interface Review {
  cr: string
  title: string
  branch: string | null
  state: ReviewState
  latest: number
  decision: { state: 'approved' | 'changes'; revision: number; head: string; at: string; sent?: boolean; thread?: { id: string; where: string } } | null
  shipped: string | null
  /** When the owner's comments were last sent to the agent (ISO), or null */
  sentAt: string | null
  /** When single threads were sent on their own (ISO), by comment id */
  threadSentAt: Record<string, string>
  canDecide: boolean
  /** When the CR was cancelled (ISO), or null */
  cancelled: string | null
  home: string
  next: { id: string; title: string } | null
  /** The port of the server the agent registered to show what the CR makes, or null */
  preview: number | null
}

const REVIEW_KEY = ['review']

async function fetchReview(): Promise<Review | null> {
  const res = await fetch('api/review')
  if (!res.ok) return null
  return res.json()
}

/**
 * Loads the CR's review state (checked every 15 s) and returns `decide`, which Approve and Request
 * changes call. `decide` sends the revision this page shows, so if the agent added a newer revision
 * after the page loaded, the hub refuses the decision instead of applying it to code you haven't seen.
 */
export function useReview(pageRevision: number | null = null) {
  const queryClient = useQueryClient()
  const { data: review = null } = useQuery({ queryKey: REVIEW_KEY, queryFn: fetchReview, refetchInterval: 15000 })

  const decide = useCallback(
    async (decision: Decision, comment?: string) => {
      if (!review) return
      const res = await fetch('api/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, revision: pageRevision ?? review.latest, ...(comment ? { comment } : {}) }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        alert(body.error ?? `Failed (${res.status})`)
      }
      await queryClient.invalidateQueries({ queryKey: REVIEW_KEY })
    },
    [review, pageRevision, queryClient],
  )

  /** Cancels the CR, or reopens it, through the repo's CR API. */
  const setCancelled = useCallback(
    async (cancel: boolean) => {
      if (!review) return
      const url = window.location.pathname.replace(/\/cr\/\d+\/.*$/, `/api/crs/${review.cr}/${cancel ? 'cancel' : 'reopen'}`)
      const res = await fetch(url, { method: 'POST' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        alert(body.error ?? `Failed (${res.status})`)
      }
      await queryClient.invalidateQueries({ queryKey: REVIEW_KEY })
    },
    [review, queryClient],
  )

  return { review, decide, setCancelled }
}

import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

export type ReviewState = 'pending' | 'approved' | 'stale' | 'changes'
export type Decision = 'approved' | 'changes' | 'clear'

export interface Review {
  cr: string
  title: string
  branch: string | null
  state: ReviewState
  latest: number
  decision: { state: 'approved' | 'changes'; revision: number; head: string; at: string } | null
  shipped: string | null
  canDecide: boolean
  home: string
}

const REVIEW_KEY = ['review']

async function fetchReview(): Promise<Review | null> {
  const res = await fetch('api/review')
  if (!res.ok) return null
  return res.json()
}

export function useReview() {
  const queryClient = useQueryClient()
  const { data: review = null } = useQuery({ queryKey: REVIEW_KEY, queryFn: fetchReview, refetchInterval: 15000 })

  const decide = useCallback(
    async (decision: Decision) => {
      if (!review) return
      const res = await fetch('api/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, revision: review.latest }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        alert(body.error ?? `Failed (${res.status})`)
      }
      await queryClient.invalidateQueries({ queryKey: REVIEW_KEY })
    },
    [review, queryClient],
  )

  return { review, decide }
}

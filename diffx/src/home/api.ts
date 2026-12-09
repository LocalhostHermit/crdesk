import { useQueries, useQuery } from '@tanstack/react-query'
import type { ReviewState } from '../ui/hooks/useReview'
import type { ReviewComment } from '../types'

export interface Revision {
  n: number
  head: string
  files: number
  additions: number
  deletions: number
  createdAt: string
}

export interface Cr {
  id: string
  title: string
  review: ReviewState
  revisions: Revision[]
}

const REFRESH = 15000

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res.json()
}

export function useRepo() {
  return useQuery({ queryKey: ['info'], queryFn: () => getJson<{ repo: string }>('/api/info') }).data?.repo ?? ''
}

export function useCrs() {
  return useQuery({ queryKey: ['crs'], queryFn: () => getJson<Cr[]>('/api/crs'), refetchInterval: REFRESH })
}

/** Number of open (not resolved) threads per CR id. */
export function useOpenThreadCounts(ids: string[]): Map<string, number> {
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['comments', id],
      queryFn: () => getJson<ReviewComment[]>(`/cr/${id}/api/comments`),
      refetchInterval: REFRESH,
    })),
  })
  const counts = new Map<string, number>()
  results.forEach((r, i) => {
    if (r.data) counts.set(ids[i], r.data.filter((c) => c.status !== 'resolved').length)
  })
  return counts
}

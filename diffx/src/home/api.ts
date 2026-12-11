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
  status: 'open' | 'shipped'
  shippedAt?: string
  revisions: Revision[]
  /** Added here: the repo it belongs to and its base URL, e.g. "/r/app/". */
  repo: string
  base: string
}

export interface Repo {
  key: string
  path: string
  url: string
}

const REFRESH = 15000

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res.json()
}

/** The repos the hub serves, and every CR of each. */
export function useCrs() {
  return useQuery({
    queryKey: ['crs'],
    queryFn: async () => {
      const repos = await getJson<Repo[]>('/api/repos')
      const lists = await Promise.all(repos.map(async (repo) =>
        (await getJson<Omit<Cr, 'repo' | 'base'>[]>(`${repo.url}api/crs`)).map((cr) => ({ ...cr, repo: repo.key, base: repo.url }))))
      return { repos, crs: lists.flat() }
    },
    refetchInterval: REFRESH,
  })
}

/** A CR's key across repos, for maps and React keys. */
export const crKey = (cr: Cr) => `${cr.repo}/${cr.id}`

/** Number of open (not resolved) threads per CR, by crKey. */
export function useOpenThreadCounts(crs: Cr[]): Map<string, number> {
  const results = useQueries({
    queries: crs.map((cr) => ({
      queryKey: ['comments', crKey(cr)],
      queryFn: () => getJson<ReviewComment[]>(`${cr.base}cr/${cr.id}/api/comments`),
      refetchInterval: REFRESH,
    })),
  })
  const counts = new Map<string, number>()
  results.forEach((r, i) => {
    if (r.data) counts.set(crKey(crs[i]), r.data.filter((c) => c.status !== 'resolved').length)
  })
  return counts
}

/** Where the hub's Claude Code skill and agent guide are, for the getting-started steps. */
export function useSetup() {
  return useQuery({ queryKey: ['setup'], queryFn: () => getJson<{ skill: string; guide: string }>('/api/setup'), staleTime: Infinity })
}

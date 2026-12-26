import { useQuery } from '@tanstack/react-query'
import type { ReviewState } from '../ui/hooks/useReview'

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
  status: 'open' | 'shipped' | 'cancelled'
  shippedAt?: string
  cancelledAt?: string
  revisions: Revision[]
  /** Place in review order (stacks bottom up, then by number); null if shipped or cancelled */
  position: number | null
  openThreads?: number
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

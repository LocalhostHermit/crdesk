import { useRef } from 'react'
import { useQuery } from '@tanstack/react-query'

interface Fetched {
  text: string | null
  /** The CR's latest revision when the hub answered, or null outside the hub */
  revision: number | null
}

async function fetchGuide(): Promise<Fetched> {
  const res = await fetch('api/guide')
  const revision = Number(res.headers.get('x-crdesk-revision')) || null
  return { text: res.ok ? await res.text() : null, revision }
}

/**
 * The CR's walkthrough, checked again every 15 s. Once the agent adds a revision, the hub's
 * walkthrough is for code this page doesn't show yet, so the page keeps the one that matches its
 * diff (`diffRevision`) until it's reloaded.
 */
export function useGuide(diffRevision: number | null): string | null {
  const { data } = useQuery({ queryKey: ['guide'], queryFn: fetchGuide, refetchInterval: 15000 })
  const kept = useRef<string | null>(null)
  if (data && (data.revision === null || diffRevision === null || data.revision === diffRevision)) kept.current = data.text
  return kept.current
}

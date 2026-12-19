import { useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Placement } from '../commentPlacement'

/**
 * Where the hub places each comment in the latest revision, by following git's diff from the
 * revision it was written on. Empty where the hub doesn't offer it (plain diffx, older revisions).
 */
export function useCommentPlaces(commentIds: string[], diffRevision: number | null): Record<string, Placement> {
  const { data } = useQuery({
    queryKey: ['comment-places', commentIds.join(',')],
    queryFn: async () => {
      const res = await fetch('api/comment-places')
      const revision = Number(res.headers.get('x-crdesk-revision')) || null
      return { places: res.ok ? ((await res.json()) as Record<string, Placement>) : {}, revision }
    },
    staleTime: Infinity,
  })
  // Places in a revision newer than the diff on screen would put comments on the wrong lines: keep
  // the last ones that match it until the page is reloaded.
  const kept = useRef<Record<string, Placement>>({})
  if (data && (data.revision === null || diffRevision === null || data.revision === diffRevision)) kept.current = data.places
  return kept.current
}

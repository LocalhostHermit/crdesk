import { useQuery } from '@tanstack/react-query'
import type { Placement } from '../commentPlacement'

/**
 * Where the hub places each comment in the latest revision, by following git's diff from the
 * revision it was written on. Empty where the hub doesn't offer it (plain diffx, older revisions).
 */
export function useCommentPlaces(commentIds: string[]): Record<string, Placement> {
  const { data = {} } = useQuery({
    queryKey: ['comment-places', commentIds.join(',')],
    queryFn: async () => {
      const res = await fetch('api/comment-places')
      return res.ok ? ((await res.json()) as Record<string, Placement>) : {}
    },
    staleTime: Infinity,
  })
  return data
}

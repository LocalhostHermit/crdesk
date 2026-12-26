import { createContext } from 'react'
import type { ReviewComment } from '../types'

/**
 * When the owner's comments were last sent to the agent (Request changes or Send to agent), in ms:
 * null if never; undefined where nothing is marked (a shipped CR, or no review).
 */
export const SentAt = createContext<number | null | undefined>(undefined)

/** An owner message written after the last send: the agent hasn't been sent it. */
export const unsent = (createdAt: number, sentAt: number | null) => sentAt === null || createdAt > sentAt

/** Open threads where the owner wrote last: the ones Request changes gives the agent to act on. */
export function countForAgent(comments: ReviewComment[]): number {
  return comments.filter((c) => c.status === 'open' && (c.replies?.at(-1)?.author ?? 'user') === 'user').length
}

/** How many owner messages in open threads haven't been sent to the agent. */
export function countUnsent(comments: ReviewComment[], sentAt: number | null): number {
  let n = 0
  for (const c of comments) {
    if (c.status !== 'open') continue
    if (unsent(c.createdAt, sentAt)) n++
    for (const r of c.replies ?? []) if (r.author === 'user' && unsent(r.createdAt, sentAt)) n++
  }
  return n
}

import { createContext } from 'react'
import type { ReviewComment } from '../types'

/**
 * When the owner's comments were last sent to the agent (Request changes or Send to agent), in ms:
 * null if never; undefined where nothing is marked (a shipped CR, or no review).
 */
export const SentAt = createContext<number | null | undefined>(undefined)

/** When single threads were sent on their own (Send on the thread), in ms, by comment id */
export const ThreadSent = createContext<Record<string, number>>({})

/** Sends one thread to the agent (and requests changes); null where threads can't be sent */
export const SendThread = createContext<((id: string) => void) | null>(null)

/** When thread `id` was last sent: with all the owner's comments, or alone, whichever is later. */
export function sentFor(sentAt: number | null | undefined, threads: Record<string, number>, id: string): number | null | undefined {
  if (sentAt === undefined) return undefined
  const alone = threads[id]
  return alone === undefined ? sentAt : Math.max(sentAt ?? -Infinity, alone)
}

/**
 * An owner message the agent hasn't had: written after the last send, and not answered by the
 * agent since (the agent can read comments before they're sent). `answeredAt` is the time of the
 * thread's last agent reply.
 */
export const unsent = (createdAt: number, sentAt: number | null, answeredAt = -Infinity) =>
  createdAt > answeredAt && (sentAt === null || createdAt > sentAt)

/** When the agent last replied in a thread; a reply without an author is the agent's. */
export const answeredAt = (c: ReviewComment) =>
  Math.max(-Infinity, ...(c.replies ?? []).filter((r) => r.author !== 'user').map((r) => r.createdAt))

/** Open threads where the owner wrote last: the ones Request changes gives the agent to act on. */
export function countForAgent(comments: ReviewComment[]): number {
  return comments.filter((c) => c.status === 'open' && (c.replies?.at(-1)?.author ?? 'user') === 'user').length
}

/** How many owner messages in thread `c` haven't been sent to the agent, given when it was sent. */
export function threadUnsent(c: ReviewComment, sent: number | null): number {
  if (c.status !== 'open') return 0
  const answered = answeredAt(c)
  let n = unsent(c.createdAt, sent, answered) ? 1 : 0
  for (const r of c.replies ?? []) if (r.author === 'user' && unsent(r.createdAt, sent, answered)) n++
  return n
}

/** How many owner messages in open threads haven't been sent to the agent. */
export function countUnsent(comments: ReviewComment[], sentAt: number | null, threads: Record<string, number> = {}): number {
  return comments.reduce((n, c) => n + threadUnsent(c, sentFor(sentAt, threads, c.id) ?? null), 0)
}

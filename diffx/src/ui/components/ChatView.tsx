import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Author, ReplyBox } from './CommentBubble'
import { TimeAgo } from './TimeAgo'

export interface ChatMessage {
  id: string
  author: 'user' | 'agent'
  body: string
  createdAt: string
}

const CHAT_KEY = ['chat']

/** The CR's chat with the agent, checked every few seconds while it's shown. */
export function useChat(enabled = true) {
  return useQuery({
    enabled,
    queryKey: CHAT_KEY,
    queryFn: async (): Promise<ChatMessage[]> => {
      const res = await fetch('api/chat', { headers: { 'X-Review-Page': '1' } })
      return res.ok ? res.json() : []
    },
    refetchInterval: 5000,
  })
}

/**
 * One thread with the agent about the whole CR, kept across revisions. Each message the owner
 * sends reaches the agent at once; the agent answers here. `canWrite` is false on a closed CR.
 */
export function ChatView({ canWrite }: { canWrite: boolean }) {
  const { data } = useChat()
  const messages = data ?? []
  // Messages already there when the chat first loads stay still; later ones fade in
  const known = useRef<Set<string> | null>(null)
  if (known.current === null && data) known.current = new Set(data.map((m) => m.id))
  const queryClient = useQueryClient()
  const send = useMutation({
    mutationFn: async (body: string) => {
      const res = await fetch('api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, author: 'user' }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `hub said ${res.status}`)
      return res.json() as Promise<ChatMessage>
    },
    onSuccess: (m) => queryClient.setQueryData<ChatMessage[]>(CHAT_KEY, (prev = []) => [...prev, m]),
  })
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [messages.length])

  const waiting = messages.at(-1)?.author === 'user'
  return (
    <div className="chat">
      <div className="chat-messages">
        {messages.length === 0 && (
          <p className="chat-empty">Ask the agent about this CR as a whole: why it's built this way, what's left, what to change. Each message reaches the agent right away; it answers here.</p>
        )}
        {messages.map((m) => (
          <div className={known.current?.has(m.id) ? 'thread-msg' : 'thread-msg chat-new'} key={m.id}>
            <div className="thread-msg-h">
              <Author agent={m.author === 'agent'} />
              <span className="thread-time"><TimeAgo className="" timestamp={Date.parse(m.createdAt)} /></span>
            </div>
            <div className="thread-body">{m.body}</div>
          </div>
        ))}
        {waiting && <p className="chat-waiting">Sent to the agent.</p>}
        <div ref={end} />
      </div>
      {send.error && <p className="chat-error">{send.error.message}</p>}
      {canWrite && <ReplyBox onSend={(body) => send.mutate(body)} placeholder="Write to the agent…" />}
    </div>
  )
}

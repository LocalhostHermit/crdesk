import { useEffect, useMemo, useState } from 'react'
import { Resizable } from 'react-resizable'
import { FileText, MessageSquare, X } from 'lucide-react'
import { renderMarkdown } from '../markdown'
import { ChatView, useChat } from './ChatView'

interface DescriptionPanelProps {
  description: string
  title?: string
  onClose: () => void
  /** Shows the Chat tab; false keeps the chat read-only (a shipped or cancelled CR) */
  chat?: { canWrite: boolean }
}

const WIDTH_KEY = 'diffx-description-width'
const TAB_KEY = 'crdesk-description-tab'
const MIN_WIDTH = 280
const DEFAULT_WIDTH = 480
// The time of the agent's last chat message the owner has seen, per CR, in this browser
const seenKey = () => `crdesk-chat-seen:${location.pathname.match(/^.*?\/cr\/[^/]+/)?.[0] ?? location.pathname}`
const maxWidth = () => Math.max(MIN_WIDTH, Math.round(window.innerWidth * 0.7))

export function DescriptionPanel({ description, title, onClose, chat }: DescriptionPanelProps) {
  const content = useMemo(() => renderMarkdown(description), [description])
  const [tab, setTab] = useState<'description' | 'chat'>(() => (localStorage.getItem(TAB_KEY) === 'chat' ? 'chat' : 'description'))
  const pick = (t: 'description' | 'chat') => {
    setTab(t)
    localStorage.setItem(TAB_KEY, t)
  }
  const shownTab = chat ? tab : 'description'
  const { data: messages = [] } = useChat(!!chat)
  // the Chat tab shows a dot while the agent has written since the owner last had it open
  const lastAgent = messages.filter((m) => m.author === 'agent').at(-1)?.createdAt ?? ''
  const [seen, setSeen] = useState(() => localStorage.getItem(seenKey()) ?? '')
  useEffect(() => {
    if (shownTab !== 'chat' || !lastAgent || lastAgent <= seen) return
    localStorage.setItem(seenKey(), lastAgent)
    setSeen(lastAgent)
  }, [shownTab, lastAgent, seen])
  const unread = shownTab !== 'chat' && lastAgent > seen
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH)
  const shown = Math.min(Math.max(width, MIN_WIDTH), maxWidth())
  return (
    <Resizable
      width={shown}
      height={0}
      axis="x"
      resizeHandles={['w']}
      minConstraints={[MIN_WIDTH, 0]}
      maxConstraints={[maxWidth(), 0]}
      onResize={(_e, data) => setWidth(data.size.width)}
      onResizeStop={(_e, data) => localStorage.setItem(WIDTH_KEY, String(Math.round(data.size.width)))}
      handle={<div className="description-resize-handle" />}
    >
      <aside className="description-panel" style={{ width: shown }}>
        <div className="description-panel-header">
          <span className="description-panel-title">{title ?? 'Description'}</span>
          <button className="description-panel-close" onClick={onClose} title="Close description">
            <X size={14} />
          </button>
        </div>
        {chat && (
          <div className="description-tabs" role="tablist">
            <button role="tab" aria-selected={shownTab === 'description'} className={shownTab === 'description' ? 'active' : ''} onClick={() => pick('description')}>
              <FileText size={14} aria-hidden />
              Description
            </button>
            <button role="tab" aria-selected={shownTab === 'chat'} className={shownTab === 'chat' ? 'active' : ''} onClick={() => pick('chat')}>
              <MessageSquare size={14} aria-hidden />
              Chat{unread && <span className="description-tab-unread" aria-label="New message" />}
            </button>
          </div>
        )}
        {shownTab === 'chat' && chat ? (
          <ChatView canWrite={chat.canWrite} />
        ) : (
          <div className="description-panel-body markdown">{content}</div>
        )}
      </aside>
    </Resizable>
  )
}

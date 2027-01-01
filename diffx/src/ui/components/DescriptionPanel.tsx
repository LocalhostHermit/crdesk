import { useEffect, useMemo, useState } from 'react'
import { Resizable } from 'react-resizable'
import { AppWindow, FileText, MessageSquare, X } from 'lucide-react'
import { renderMarkdown } from '../markdown'
import { ChatView, useChat } from './ChatView'
import { PreviewView } from './PreviewView'

interface DescriptionPanelProps {
  description: string
  title?: string
  onClose: () => void
  /** Shows the Chat tab; false keeps the chat read-only (a shipped or cancelled CR) */
  chat?: { canWrite: boolean }
  /** The port of the agent's server for this CR: shows the Preview tab; null hides it */
  preview?: number | null
  /** The tab picked, kept by the page so the view bar's Preview button can open it */
  tab: PanelTab
  onTabChange: (tab: PanelTab) => void
}

export type PanelTab = 'description' | 'chat' | 'preview'
type Tab = PanelTab

const WIDTH_KEY = 'diffx-description-width'
const MIN_WIDTH = 280
const DEFAULT_WIDTH = 480
// The time of the agent's last chat message the owner has seen, per CR, in this browser
const seenKey = () => `crdesk-chat-seen:${location.pathname.match(/^.*?\/cr\/[^/]+/)?.[0] ?? location.pathname}`
const maxWidth = () => Math.max(MIN_WIDTH, Math.round(window.innerWidth * 0.7))

export function DescriptionPanel({ description, title, onClose, chat, preview = null, tab, onTabChange: pick }: DescriptionPanelProps) {
  const content = useMemo(() => renderMarkdown(description), [description])
  // a tab the CR doesn't have (no chat, or no preview) shows the description
  const shownTab: Tab = (tab === 'chat' && chat) || (tab === 'preview' && preview !== null) ? tab : 'description'
  const [resizing, setResizing] = useState(false)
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
      onResizeStart={() => setResizing(true)}
      onResize={(_e, data) => setWidth(data.size.width)}
      onResizeStop={(_e, data) => {
        setResizing(false)
        localStorage.setItem(WIDTH_KEY, String(Math.round(data.size.width)))
      }}
      handle={<div className="description-resize-handle" />}
    >
      <aside className="description-panel" style={{ width: shown }}>
        <div className="description-panel-header">
          <span className="description-panel-title">{title ?? 'Description'}</span>
          <button className="description-panel-close" onClick={onClose} title="Close description">
            <X size={14} />
          </button>
        </div>
        {(chat || preview !== null) && (
          <div className="description-tabs" role="tablist">
            <button role="tab" aria-selected={shownTab === 'description'} className={shownTab === 'description' ? 'active' : ''} onClick={() => pick('description')}>
              <FileText size={14} aria-hidden />
              Description
            </button>
            {chat && (
              <button role="tab" aria-selected={shownTab === 'chat'} className={shownTab === 'chat' ? 'active' : ''} onClick={() => pick('chat')}>
                <MessageSquare size={14} aria-hidden />
                Chat{unread && <span className="description-tab-unread" aria-label="New message" />}
              </button>
            )}
            {preview !== null && (
              <button role="tab" aria-selected={shownTab === 'preview'} className={shownTab === 'preview' ? 'active' : ''} onClick={() => pick('preview')}>
                <AppWindow size={14} aria-hidden />
                Preview
              </button>
            )}
          </div>
        )}
        {shownTab === 'chat' && chat ? (
          <ChatView canWrite={chat.canWrite} />
        ) : shownTab === 'preview' && preview !== null ? (
          <PreviewView port={preview} resizing={resizing} />
        ) : (
          <div className="description-panel-body markdown">{content}</div>
        )}
      </aside>
    </Resizable>
  )
}

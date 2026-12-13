import { useMemo, useState } from 'react'
import { Resizable } from 'react-resizable'
import { X } from 'lucide-react'
import { renderMarkdown } from '../markdown'

interface DescriptionPanelProps {
  description: string
  title?: string
  onClose: () => void
}

const WIDTH_KEY = 'diffx-description-width'
const MIN_WIDTH = 280
const DEFAULT_WIDTH = 480
const maxWidth = () => Math.max(MIN_WIDTH, Math.round(window.innerWidth * 0.7))

export function DescriptionPanel({ description, title, onClose }: DescriptionPanelProps) {
  const content = useMemo(() => renderMarkdown(description), [description])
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
        <div className="description-panel-body markdown">{content}</div>
      </aside>
    </Resizable>
  )
}

import { useMemo } from 'react'
import { X } from 'lucide-react'
import { renderMarkdown } from '../markdown'

interface DescriptionPanelProps {
  description: string
  onClose: () => void
}

export function DescriptionPanel({ description, onClose }: DescriptionPanelProps) {
  const content = useMemo(() => renderMarkdown(description), [description])
  return (
    <aside className="description-panel">
      <div className="description-panel-header">
        <span>Description</span>
        <button className="description-panel-close" onClick={onClose} title="Close description">
          <X size={14} />
        </button>
      </div>
      <div className="description-panel-body markdown">{content}</div>
    </aside>
  )
}

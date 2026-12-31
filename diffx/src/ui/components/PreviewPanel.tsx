import { useEffect, useState } from 'react'
import { Resizable } from 'react-resizable'
import { ExternalLink, RotateCw, X } from 'lucide-react'

interface PreviewPanelProps {
  /** The port of the agent's server, shown in the header */
  port: number
  onClose: () => void
}

const WIDTH_KEY = 'crdesk-preview-width'
const MIN_WIDTH = 320
const maxWidth = () => Math.max(MIN_WIDTH, Math.round(window.innerWidth * 0.8))

/**
 * What the CR makes, next to its diff: the agent's server in a frame. `preview` (relative to the
 * CR page) points the hub's preview port at this CR's server and redirects there, so the frame
 * holds a page of another origin, which can't reach the hub. The sandbox keeps it from navigating
 * the CR page away; everything else an app needs (scripts, its own storage, forms, popups) works.
 */
export function PreviewPanel({ port, onClose }: PreviewPanelProps) {
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH_KEY)) || Math.round(window.innerWidth / 2))
  const [load, setLoad] = useState(0)
  // While dragging, the pointer crosses the frame, whose page would take the moves and end the drag
  const [resizing, setResizing] = useState(false)
  const shown = Math.min(Math.max(width, MIN_WIDTH), maxWidth())
  // Only the CR being looked at is previewed: closing the panel, leaving the page or going to
  // another CR tells the hub to stop showing it
  useEffect(() => {
    const close = () => navigator.sendBeacon('preview/close')
    window.addEventListener('pagehide', close)
    return () => {
      window.removeEventListener('pagehide', close)
      close()
    }
  }, [])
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
      <aside className="description-panel preview-panel" style={{ width: shown }}>
        <div className="description-panel-header preview-panel-header">
          <span className="description-panel-title">Preview <span className="preview-panel-port">port {port}</span></span>
          <span className="preview-panel-actions">
            <button className="description-panel-close" onClick={() => setLoad((n) => n + 1)} title="Reload the preview">
              <RotateCw size={14} />
            </button>
            <a className="description-panel-close" href="preview" target="_blank" rel="noopener" title="Open the preview in a new tab">
              <ExternalLink size={14} />
            </a>
            <button className="description-panel-close" onClick={onClose} title="Close the preview">
              <X size={14} />
            </button>
          </span>
        </div>
        <iframe
          key={load}
          className={resizing ? 'preview-panel-frame preview-panel-resizing' : 'preview-panel-frame'}
          src="preview"
          title={`Preview of the server on port ${port}`}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
        />
      </aside>
    </Resizable>
  )
}

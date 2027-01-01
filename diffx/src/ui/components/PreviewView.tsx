import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Monitor, RotateCw } from 'lucide-react'

interface PreviewViewProps {
  /** The port of the agent's server */
  port: number
  /** The panel is being resized: the frame lets the pointer through, or its page would end the drag */
  resizing: boolean
}

/**
 * What the CR makes, in the side panel's Preview tab: the agent's server in a frame. `preview`
 * (relative to the CR page) points the hub's preview port at this CR's server and redirects there,
 * so the frame holds a page of another origin, which can't reach the hub. The sandbox keeps it from
 * navigating the CR page away; everything else an app needs (scripts, its own storage, forms,
 * popups) works.
 */
// Widescreen renders the page at this size and scales it down to the panel's width
const WIDE = { width: 1920, height: 1080 }
const WIDE_KEY = 'crdesk-preview-wide'

export function PreviewView({ port, resizing }: PreviewViewProps) {
  const [load, setLoad] = useState(0)
  const [wide, setWide] = useState(() => localStorage.getItem(WIDE_KEY) === '1')
  const toggleWide = () => {
    setWide(!wide)
    localStorage.setItem(WIDE_KEY, wide ? '0' : '1')
  }
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const el = box.current
    if (!wide || !el) return
    const fit = () => setScale(el.clientWidth / WIDE.width)
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [wide])
  // Only the CR being looked at is previewed: leaving the tab, closing the panel, leaving the page
  // or going to another CR tells the hub to stop showing it
  useEffect(() => {
    const close = () => navigator.sendBeacon('preview/close')
    window.addEventListener('pagehide', close)
    return () => {
      window.removeEventListener('pagehide', close)
      close()
    }
  }, [])
  return (
    <>
      <div className="preview-bar">
        <span className="preview-port">Port {port}</span>
        <span className="preview-actions">
          <button
            className={wide ? 'description-panel-close preview-wide-on' : 'description-panel-close'}
            aria-pressed={wide}
            onClick={toggleWide}
            title={wide ? 'Fit the preview to the panel' : 'Widescreen: show the page at 1920 × 1080 (16:9), scaled to fit'}
          >
            <Monitor size={14} />
          </button>
          <button className="description-panel-close" onClick={() => setLoad((n) => n + 1)} title="Reload the preview">
            <RotateCw size={14} />
          </button>
          <a className="description-panel-close" href="preview" target="_blank" rel="noopener" title="Open the preview in a new tab">
            <ExternalLink size={14} />
          </a>
        </span>
      </div>
      <div className={wide ? 'preview-box preview-stage' : 'preview-box'}>
        <div ref={box} className={wide ? 'preview-screen' : 'preview-box'}>
        <iframe
          key={load}
          className={resizing ? 'preview-frame preview-frame-resizing' : 'preview-frame'}
          style={wide ? { width: WIDE.width, height: WIDE.height, transform: `scale(${scale})` } : undefined}
          src="preview"
          title={`Preview of the server on port ${port}`}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
        />
        </div>
      </div>
    </>
  )
}

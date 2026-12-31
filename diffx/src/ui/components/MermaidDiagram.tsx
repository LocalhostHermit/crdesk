import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTheme } from '../theme'

// Mermaid is large, so it's loaded the first time a page draws a diagram, never before.
let mermaid: Promise<typeof import('mermaid')['default']> | null = null
const loadMermaid = () => (mermaid ??= import('mermaid').then((m) => m.default))

let count = 0

const darkQuery = () => matchMedia('(prefers-color-scheme: dark)')

/**
 * Whether the page shows dark mode now. Mermaid writes its colours into the SVG, so it's told
 * which mode to draw in: the owner's choice, or the system's when they chose System.
 */
function useDark(): boolean {
  const theme = useTheme()
  const systemDark = useSyncExternalStore(
    (l) => {
      const q = darkQuery()
      q.addEventListener('change', l)
      return () => q.removeEventListener('change', l)
    },
    () => darkQuery().matches,
  )
  return theme === 'system' ? systemDark : theme === 'dark'
}

/**
 * A ```mermaid block drawn as a diagram, in the page's light or dark colours, with its source
 * one click away. Mermaid's strict mode encodes any HTML in the diagram's text, turns off click
 * handlers and cleans the SVG it returns, so a diagram can't run code in the page. A diagram it
 * can't draw shows its source and the reason.
 */
export function MermaidDiagram({ source }: { source: string }) {
  const dark = useDark()
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showSource, setShowSource] = useState(false)

  useEffect(() => {
    let live = true
    loadMermaid()
      .then(async (m) => {
        m.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, theme: dark ? 'dark' : 'default' })
        const { svg } = await m.render(`mermaid-diagram-${++count}`, source)
        if (live) {
          setSvg(svg)
          setError(null)
        }
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      live = false
    }
  }, [source, dark])

  const sourceShown = showSource || error !== null
  return (
    <figure className="mermaid-diagram">
      {error === null && (
        <button type="button" className="mermaid-toggle" onClick={() => setShowSource(!showSource)}>
          {showSource ? 'Diagram' : 'Source'}
        </button>
      )}
      {sourceShown ? (
        <pre><code>{source}</code></pre>
      ) : svg === null ? (
        <div className="mermaid-loading">Drawing the diagram…</div>
      ) : (
        <div className="mermaid-svg" dangerouslySetInnerHTML={{ __html: svg }} />
      )}
      {error !== null && <figcaption className="mermaid-error">Can't draw this diagram: {error}</figcaption>}
    </figure>
  )
}

import { useEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { useNarrow } from '../useNarrow'
import '../styles/scroll-top.css'

/**
 * Phones only: a round button that scrolls back to the top, shown once you've scrolled down. It
 * follows whichever area scrolls: the page, or the CR page's main area.
 */
export function ScrollTop() {
  const narrow = useNarrow()
  const [shown, setShown] = useState(false)
  const scroller = useRef<Element | null>(null)

  useEffect(() => {
    if (!narrow) return
    const onScroll = (e: Event) => {
      const el = e.target === document ? document.scrollingElement : (e.target as Element)
      if (!el || !(el === document.scrollingElement || el.classList.contains('main-scroll'))) return
      scroller.current = el
      setShown(el.scrollTop > 600)
    }
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', onScroll, { capture: true })
  }, [narrow])

  if (!narrow || !shown) return null
  return (
    <button className="scroll-top" onClick={() => scroller.current?.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })} title="Back to top">
      <ArrowUp size={18} />
    </button>
  )
}

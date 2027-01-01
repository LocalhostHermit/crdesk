import { useEffect, useState } from 'react'
import { Check, PanelLeftClose, PanelLeftOpen } from 'lucide-react'

/** Where each entry of the contents scrolls to, in GuideView */
export const stepId = (i: number) => `guide-step-${i + 1}`
export const OVERVIEW_ID = 'guide-overview'
export const OTHER_ID = 'guide-other-changes'
export const NOT_COVERED_ID = 'guide-not-covered'

interface GuideContentsProps {
  /** The walkthrough has an overview (its intro), listed first */
  overview?: boolean
  steps: { title: string; viewed: boolean }[]
  other: number
  uncovered: number
  collapsed?: boolean
  onToggleCollapse?: () => void
  /** Called after a jump, so a phone can close the drawer */
  onJump?: () => void
  /** In one-step mode: the page shown (the Overview, when there is one, then each step), and how to show another */
  current?: number | null
  onSelect?: (page: number) => void
}

/** The step the reader is in: the last one whose top has passed the top of the scrolling pane */
function useActiveStep(count: number): number {
  const [active, setActive] = useState(0)
  useEffect(() => {
    let scroller: Element | null = null
    let frame = 0
    const update = () => {
      if (!scroller) return
      const top = scroller.getBoundingClientRect().top + 32
      let current = 0
      for (let i = 0; i < count; i++) {
        const el = document.getElementById(stepId(i))
        if (el && el.getBoundingClientRect().top <= top) current = i
      }
      setActive(current)
    }
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    // the Guide renders next to the sidebar, so it may not be there on the first frame
    const attach = () => {
      scroller = document.getElementById(stepId(0))?.closest('.main-scroll') ?? null
      if (!scroller) {
        frame = requestAnimationFrame(attach)
        return
      }
      scroller.addEventListener('scroll', onScroll, { passive: true })
      update()
    }
    attach()
    return () => {
      cancelAnimationFrame(frame)
      scroller?.removeEventListener('scroll', onScroll)
    }
  }, [count])
  return active
}

function jumpTo(id: string, onJump?: () => void) {
  const el = document.getElementById(id)
  if (!el) return
  // Other changes and Not covered are collapsed: open them, since that's what the reader wants
  if (el instanceof HTMLDetailsElement) el.open = true
  el.scrollIntoView({ block: 'start' })
  onJump?.()
}

/** The walkthrough's table of contents, in the sidebar while the Guide view is open */
export function GuideContents({ overview, steps, other, uncovered, collapsed, onToggleCollapse, onJump, current, onSelect }: GuideContentsProps) {
  const scrolled = useActiveStep(steps.length)
  const oneStep = current != null && onSelect != null
  const first = overview ? 1 : 0 // the page of step 1
  const active = oneStep ? current - first : scrolled
  // one at a time, a row opens its page; Other changes and Not covered are on the last one
  const open = (page: number, id?: string) => {
    if (!oneStep) return id && jumpTo(id, onJump)
    onSelect(page)
    if (id) requestAnimationFrame(() => requestAnimationFrame(() => jumpTo(id)))
    onJump?.()
  }
  const lastPage = first + steps.length - 1

  const toggle = onToggleCollapse && (
    <button
      className="sidebar-toggle"
      onClick={onToggleCollapse}
      title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
    >
      {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
    </button>
  )
  if (collapsed) return <div className="ft"><div className="ft-search">{toggle}</div></div>
  const viewed = steps.filter((s) => s.viewed).length

  return (
    <nav className={oneStep ? 'ft toc toc-cards' : 'ft toc'} aria-label="Walkthrough steps">
      <div className="ft-search">
        {toggle}
        <span className="toc-heading">Walkthrough</span>
        <span className="toc-progress-label">{viewed} of {steps.length} viewed</span>
      </div>
      <div className="toc-progress" role="progressbar" aria-label="Steps viewed" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={viewed}>
        <span style={{ transform: `scaleX(${steps.length ? viewed / steps.length : 0})` }} />
      </div>
      {overview && (
        <ul className="ft-list toc-list toc-overview">
          <li>
            <button className={`toc-row${oneStep && current === 0 ? ' toc-active' : ''}`} onClick={() => (oneStep ? open(0) : jumpTo(OVERVIEW_ID, onJump))}>
              <span className="toc-title">Overview</span>
            </button>
          </li>
        </ul>
      )}
      <ol className="ft-list toc-list">
        {steps.map((s, i) => (
          <li key={i} className={s.viewed ? 'toc-step toc-step-viewed' : 'toc-step'}>
            <button
              className={`toc-row${i === active ? ' toc-active' : ''}${s.viewed ? ' toc-viewed' : ''}`}
              aria-current={i === active ? 'step' : undefined}
              onClick={() => (oneStep ? open(first + i) : jumpTo(stepId(i), onJump))}
            >
              <span className="toc-number">{s.viewed ? <Check size={12} aria-label="Viewed" /> : i + 1}</span>
              <span className="toc-title">{s.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <ul className="ft-list toc-list toc-more">
        <li>
          <button className="toc-row" onClick={() => open(lastPage, OTHER_ID)}>
            <span className="toc-title">Other changes</span>
            <span className="toc-count">{other}</span>
          </button>
        </li>
        {uncovered > 0 && (
          <li>
            <button className="toc-row toc-uncovered" onClick={() => open(lastPage, NOT_COVERED_ID)}>
              <span className="toc-title">Not covered</span>
              <span className="toc-count">{uncovered}</span>
            </button>
          </li>
        )}
      </ul>
    </nav>
  )
}

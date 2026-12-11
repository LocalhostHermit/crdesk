import { useCallback, useEffect, useState } from 'react'
import type { Rect } from './placeCard'
import type { TourStep } from './Tour'

/**
 * The step's control on screen: runs the step's before(), scrolls the control into view, and
 * keeps its position current while the page scrolls or resizes. found is false when the control
 * isn't on the page and the step's ghost area is used instead; null when there's neither.
 */
export function useTargetRect(step: TourStep): { rect: Rect; found: boolean } | null {
  const [target, setTarget] = useState<{ rect: Rect; found: boolean } | null>(null)

  const measure = useCallback(() => {
    const el = document.querySelector(step.target)
    if (el) {
      const b = el.getBoundingClientRect()
      setTarget({ rect: { left: b.left, top: b.top, width: b.width, height: b.height }, found: true })
    } else if (step.ghost) {
      setTarget({ rect: step.ghost(innerWidth, innerHeight), found: false })
    } else {
      setTarget(null)
    }
  }, [step])

  useEffect(() => {
    step.before?.()
    // Give a view switch a moment to draw, then bring the control into view.
    const t = setTimeout(() => {
      document.querySelector(step.target)?.scrollIntoView({ block: 'nearest' })
      measure()
    }, step.before ? 300 : 0)
    return () => clearTimeout(t)
  }, [step, measure])

  useEffect(() => {
    addEventListener('resize', measure)
    addEventListener('scroll', measure, true)
    return () => {
      removeEventListener('resize', measure)
      removeEventListener('scroll', measure, true)
    }
  }, [measure])

  return target
}

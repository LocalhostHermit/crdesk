import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { type CardPos, placeCard, type Rect } from './placeCard'
import { TourShell } from './TourShell'
import { useKeydown } from './useKeydown'
import { useTargetRect } from './useTargetRect'

export interface TourStep {
  /** CSS selector of the control the step is about. */
  target: string
  title: string
  body: ReactNode
  /** When the control isn't on the page: the area to outline instead, and what to say there. */
  ghost?: (width: number, height: number) => Rect
  ghostBody?: ReactNode
  /** Put the card beside the control rather than above or below it (for tall controls). */
  beside?: boolean
  /** Runs before the step is shown, for example to switch views. */
  before?: () => void
}

/** The page dimmed except one control, with a card about it. Esc or Skip closes; Done finishes. */
export function Tour({ steps, onClose }: { steps: TourStep[]; onClose: () => void }) {
  const [n, setN] = useState(0)
  const step = steps[n]
  const last = n === steps.length - 1
  const target = useTargetRect(step)
  const card = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CardPos | null>(null)

  useKeydown((e) => {
    if (e.key === 'Escape') onClose()
    if (e.key === 'ArrowRight') setN((i) => Math.min(i + 1, steps.length - 1))
    if (e.key === 'ArrowLeft') setN((i) => Math.max(i - 1, 0))
  })

  useLayoutEffect(() => {
    if (!card.current) return
    const size = { width: card.current.offsetWidth, height: card.current.offsetHeight }
    setPos(placeCard(target?.rect ?? null, size, !!step.beside, { width: innerWidth, height: innerHeight }))
  }, [target, step])

  const cardWidth = card.current?.offsetWidth ?? 320
  return (
    <TourShell
      title={step.title}
      hole={target?.rect}
      ghost={target ? !target.found : false}
      cardRef={card}
      cardStyle={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
      lead={
        pos && pos.arrow !== 'none' && (
          <span
            className={`tour-arrow tour-arrow-${pos.arrow}`}
            style={pos.arrow === 'left' ? undefined : { left: Math.min(Math.max(16, pos.arrowX - 6), cardWidth - 28) }}
          />
        )
      }
      foot={
        <>
          <span className="tour-dots" aria-label={`Step ${n + 1} of ${steps.length}`}>
            {steps.map((_, i) => (
              <i key={i} className={i === n ? 'on' : undefined} />
            ))}
          </span>
          <button className="btn btn-sm btn-ghost" onClick={n === 0 ? onClose : () => setN(n - 1)}>
            {n === 0 ? 'Skip' : 'Back'}
          </button>
          <button className="btn btn-sm btn-primary" autoFocus onClick={last ? onClose : () => setN(n + 1)}>
            {last ? 'Done' : 'Next'}
          </button>
        </>
      }
    >
      {target && !target.found && step.ghostBody ? step.ghostBody : step.body}
    </TourShell>
  )
}

/** The card that offers a tour: Start runs it, Skip closes. */
export function TourWelcome({ title, children, onStart, onSkip }: { title: string; children: ReactNode; onStart: () => void; onSkip: () => void }) {
  useKeydown((e) => e.key === 'Escape' && onSkip())
  return (
    <TourShell
      title={title}
      cardClass="tour-welcome"
      lead={<img className="tour-mark" src="/favicon.svg" alt="" />}
      foot={
        <>
          <button className="btn btn-sm btn-ghost" onClick={onSkip}>
            Skip
          </button>
          <button className="btn btn-sm btn-primary" autoFocus onClick={onStart}>
            Start tour
          </button>
        </>
      }
    >
      {children}
    </TourShell>
  )
}

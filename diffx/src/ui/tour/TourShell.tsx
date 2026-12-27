import { type CSSProperties, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { PAD, type Rect } from './placeCard'
import '../styles/tour.css'

/**
 * The overlay both tour cards share: the page dimmed, or dimmed except a cut-out around one
 * control (hole), and a card with a title, a body and buttons (foot).
 */
export function TourShell({ title, hole, ghost, cardRef, cardClass, cardStyle, lead, children, foot }: {
  title: string
  hole?: Rect | null
  /** Outline the hole as a dashed area: the control isn't on the page yet. */
  ghost?: boolean
  cardRef?: Ref<HTMLDivElement>
  cardClass?: string
  cardStyle?: CSSProperties
  /** Drawn above the title: the arrow pointing at the control, or the welcome card's logo. */
  lead?: ReactNode
  children: ReactNode
  foot: ReactNode
}) {
  return createPortal(
    <div className="tour" role="dialog" aria-label={title}>
      {hole ? (
        <div
          className={`tour-hole${ghost ? ' tour-ghost' : ''}`}
          style={{ transform: `translate(${hole.left - PAD}px, ${hole.top - PAD}px)`, width: hole.width + PAD * 2, height: hole.height + PAD * 2 }}
        />
      ) : (
        <div className="tour-dim" />
      )}
      <div ref={cardRef} className={`tour-card${cardClass ? ' ' + cardClass : ''}`} style={cardStyle}>
        {lead}
        <h3>{title}</h3>
        <div className="tour-body">{children}</div>
        <div className="tour-foot">{foot}</div>
      </div>
    </div>,
    document.body,
  )
}

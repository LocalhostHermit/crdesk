export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

export interface CardPos {
  left: number
  top: number
  /** Which side of the card points at the control, or none. */
  arrow: 'top' | 'bottom' | 'left' | 'none'
  /** For top and bottom arrows: how far from the card's left edge the control's centre is. */
  arrowX: number
}

/** Space between the control and the cut-out around it. */
export const PAD = 6
const GAP = 14
const EDGE = 12

/**
 * Where the card goes: below the control, else above it; beside it for tall controls; centred
 * when there's no control. Always on screen.
 */
export function placeCard(target: Rect | null, card: { width: number; height: number }, beside: boolean, screen: { width: number; height: number }): CardPos {
  const { width: cw, height: ch } = card
  if (!target) return { left: (screen.width - cw) / 2, top: (screen.height - ch) / 2, arrow: 'none', arrowX: 0 }
  const clampX = (x: number) => Math.min(Math.max(EDGE, x), screen.width - cw - EDGE)
  const clampY = (y: number) => Math.min(Math.max(EDGE, y), screen.height - ch - EDGE)
  const centred = clampX(target.left + target.width / 2 - cw / 2)
  const arrowX = target.left + target.width / 2 - centred
  const below = target.top + target.height + PAD + GAP
  const above = target.top - PAD - GAP - ch
  const right = target.left + target.width + PAD + GAP
  if (beside && right + cw + EDGE <= screen.width) return { left: right, top: clampY(target.top), arrow: 'left', arrowX: 0 }
  if (!beside && below + ch + EDGE <= screen.height) return { left: centred, top: below, arrow: 'top', arrowX }
  if (!beside && above >= EDGE) return { left: centred, top: above, arrow: 'bottom', arrowX }
  return { left: centred, top: clampY(screen.height - ch - EDGE), arrow: 'none', arrowX: 0 }
}

import type { FileDiffMetadata } from '@pierre/diffs'
import type { ReviewComment } from '../types'

type Side = ReviewComment['side']

/** Where a comment is drawn: its own line numbers, or the ones its code moved to. */
export interface Placement {
  side: Side
  lineNumber: number
  startLineNumber?: number
  /** A later revision rewrote its lines; it's drawn on the lines that replaced them. */
  changed?: boolean
  /** Its code is gone from the diff; it's drawn on its old line numbers, marked outdated. */
  outdated?: boolean
}

/** A comment as the page draws it: line numbers from its placement, and the changed or outdated mark. */
export type PlacedComment = ReviewComment & { changed?: boolean; outdated?: boolean }

/** A line's text, or null when the diff doesn't hold that line (outside a partial diff's hunks). */
export function lineText(file: FileDiffMetadata, side: Side, lineNumber: number): string | null {
  const lines = side === 'additions' ? file.additionLines : file.deletionLines
  if (!file.isPartial) {
    const line = lines[lineNumber - 1]
    return line === undefined ? null : line.replace(/\n$/, '')
  }
  for (const hunk of file.hunks) {
    const start = side === 'additions' ? hunk.additionStart : hunk.deletionStart
    const count = side === 'additions' ? hunk.additionCount : hunk.deletionCount
    if (lineNumber >= start && lineNumber < start + count) {
      const index = (side === 'additions' ? hunk.additionLineIndex : hunk.deletionLineIndex) + (lineNumber - start)
      const line = lines[index]
      return line === undefined ? null : line.replace(/\n$/, '')
    }
  }
  return null
}

/** Every line number on one side that the diff holds, in order. */
function lineNumbers(file: FileDiffMetadata, side: Side): number[] {
  if (!file.isPartial) {
    const count = (side === 'additions' ? file.additionLines : file.deletionLines).length
    return Array.from({ length: count }, (_, i) => i + 1)
  }
  return file.hunks.flatMap((hunk) => {
    const start = side === 'additions' ? hunk.additionStart : hunk.deletionStart
    const count = side === 'additions' ? hunk.additionCount : hunk.deletionCount
    return Array.from({ length: count }, (_, i) => start + i)
  })
}

/**
 * Where to draw a comment in this diff. A comment keeps the text of the lines it was written on
 * (`lineContent`). If those lines are still at its line numbers, it stays; if a later revision moved
 * them, it follows them to the nearest place they now are. If they're gone, it stays on its line
 * numbers marked outdated, so its thread can still be read; null if the diff doesn't hold that line.
 *
 * For a block that spans both sides, only its last line is matched (that's where the comment sits).
 * A comment without saved text stays on its line numbers.
 */
export function placeComment(comment: ReviewComment, file: FileDiffMetadata): Placement | null {
  const own: Placement = { side: comment.side, lineNumber: comment.lineNumber, startLineNumber: comment.startLineNumber }
  const crossSide = !!comment.startSide && comment.startSide !== comment.side
  let block = comment.lineContent.replace(/\n$/, '').split('\n')
  if (crossSide) block = [block[block.length - 1].replace(/^[-+ ] /, '')]
  if (comment.lineContent === '') return lineText(file, comment.side, comment.lineNumber) === null ? null : own

  const matchesAt = (last: number) =>
    block.every((text, i) => lineText(file, comment.side, last - (block.length - 1 - i)) === text)

  if (matchesAt(comment.lineNumber)) return own
  let best: number | null = null
  for (const n of lineNumbers(file, comment.side)) {
    if (matchesAt(n) && (best === null || Math.abs(n - comment.lineNumber) < Math.abs(best - comment.lineNumber))) best = n
  }
  if (best === null) return lineText(file, comment.side, comment.lineNumber) === null ? null : { ...own, outdated: true }
  const shift = best - comment.lineNumber
  return {
    side: comment.side,
    lineNumber: best,
    startLineNumber: comment.startLineNumber === undefined || crossSide ? comment.startLineNumber : comment.startLineNumber + shift,
  }
}

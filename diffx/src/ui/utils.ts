import type { ReviewComment } from '../types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The full local date and time with the month as text, e.g. "9 Dec 2026, 15:57 PST". */
export function fullTime(timestamp: number): string {
  const d = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  const zone = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())} ${zone ?? ''}`.trimEnd()
}

export function timeAgo(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000)
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

export function truncate(text: string, maxLen: number): string {
  const firstLine = text.split('\n')[0]
  if (firstLine.length <= maxLen) return firstLine
  return firstLine.slice(0, maxLen) + '…'
}

export function fileName(filePath: string): string {
  const parts = filePath.split('/')
  return parts[parts.length - 1]
}

export type CommentStatus = 'open' | 'replied' | 'resolved'

export function getCommentStatus(comment: ReviewComment): CommentStatus {
  if (comment.status === 'resolved') return 'resolved'
  const last = comment.replies?.at(-1)
  return last && (last.author ?? 'agent') === 'agent' ? 'replied' : 'open'
}

// navigator.clipboard only exists on secure pages (https or localhost). Over plain http
// (e.g. the tailnet) copy through a selected textarea instead.
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
    }
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  const ok = document.execCommand('copy')
  textarea.remove()
  if (!ok) throw new Error('copy failed')
}

/** A comment's lines: "12", "10–12", or "−10–+12" for a block that starts on a removed line. */
export function lineRange(comment: ReviewComment, dash = '–'): string {
  if (!comment.startLineNumber) return `${comment.lineNumber}`
  if (!comment.startSide) return `${comment.startLineNumber}${dash}${comment.lineNumber}`
  const sign = (side: ReviewComment['side']) => (side === 'deletions' ? '−' : '+')
  return `${sign(comment.startSide)}${comment.startLineNumber}${dash}${sign(comment.side)}${comment.lineNumber}`
}

/** `text` with the characters that mean something in XML written as entities. */
function xml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Every comment as the XML block "Copy comments" puts on the clipboard for an agent. Paths, code and
 * comment text are escaped, so a file name or line can't close a tag and add comments of its own.
 */
export function formatComments(comments: ReviewComment[]): string {
  if (comments.length === 0) return ''

  const grouped = new Map<string, ReviewComment[]>()
  for (const comment of comments) {
    const list = grouped.get(comment.filePath) ?? []
    list.push(comment)
    grouped.set(comment.filePath, list)
  }

  const lines: string[] = ['<code-review-comments>']
  for (const [filePath, fileComments] of grouped) {
    lines.push(`<file path="${xml(filePath)}">`)
    for (const comment of fileComments) {
      lines.push(`<comment line="${lineRange(comment, '-')}">`)
      // A block spanning removed and added lines already marks each line with - / + / space.
      const prefix = comment.side === 'additions' ? '+ ' : '- '
      const code = comment.startSide ? comment.lineContent : comment.lineContent.split('\n').map((l) => prefix + l).join('\n')
      lines.push(`<code>${xml(code)}</code>`)
      lines.push(xml(comment.body))
      lines.push('</comment>')
    }
    lines.push('</file>')
  }
  lines.push('</code-review-comments>')
  return lines.join('\n')
}

import { useContext, useEffect, useMemo, useRef, useState, memo } from 'react'
import { FileDiff } from '@pierre/diffs/react'
import type { DiffLineAnnotation, FileDiffMetadata, AnnotationSide, SelectedLineRange } from '@pierre/diffs'
import type { CommentActions, DiffStyle, ReviewComment } from '../../types'
import { BlockTip } from './BlockTip'
import { CommentForm } from './CommentForm'
import { CommentBubble } from './CommentBubble'
import { DIFF_THEME, useTheme } from '../theme'
import { COMMENT_CSS, LIGHT_DIFF_CSS } from '../diffColours'
import { copyText } from '../utils'
import { SendThread } from '../sent'
import { Check, Code, Copy, Eye, Image, MessageSquare } from 'lucide-react'
import { ImagePreview } from './BinaryFileDiff'
import { FilePreview, previewKind } from './FilePreview'

interface PendingComment {
  side: AnnotationSide
  lineNumber: number
  startLineNumber?: number
  startSide?: AnnotationSide
}

interface Row {
  deletions?: number
  additions?: number
  text: string
  mark: string
}

/** The diff's lines in unified order, each with its old and/or new line number. */
function unifiedRows(fileDiff: FileDiffMetadata): Row[] {
  const rows: Row[] = []
  const text = (lines: string[], i: number) => (lines[i] ?? '').replace(/\n$/, '')
  for (const hunk of fileDiff.hunks) {
    let deletion = hunk.deletionStart
    let addition = hunk.additionStart
    for (const block of hunk.hunkContent) {
      if (block.type === 'context') {
        for (let i = 0; i < block.lines; i++) {
          rows.push({ deletions: deletion++, additions: addition++, text: text(fileDiff.additionLines, block.additionLineIndex + i), mark: ' ' })
        }
      } else {
        for (let i = 0; i < block.deletions; i++) {
          rows.push({ deletions: deletion++, text: text(fileDiff.deletionLines, block.deletionLineIndex + i), mark: '-' })
        }
        for (let i = 0; i < block.additions; i++) {
          rows.push({ additions: addition++, text: text(fileDiff.additionLines, block.additionLineIndex + i), mark: '+' })
        }
      }
    }
  }
  return rows
}

const KIND: Record<FileDiffMetadata['type'], string> = {
  change: 'Modified',
  new: 'Added',
  deleted: 'Deleted',
  'rename-pure': 'Renamed',
  'rename-changed': 'Renamed',
}

/** Copies the file's path; shows a check for a moment after. */
function CopyPath({ path }: { path: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="file-copy-path"
      title={copied ? 'Copied' : 'Copy path'}
      aria-label="Copy path"
      onClick={(e) => {
        e.stopPropagation()
        copyText(path).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  )
}

interface FileDiffCardProps extends CommentActions {
  id?: string
  fileDiff: FileDiffMetadata
  filePath: string
  annotations: DiffLineAnnotation<ReviewComment>[]
  diffStyle: DiffStyle
  tabSize: number
  softWrap: boolean
  viewed: boolean
  onViewedChange: (filePath: string, viewed: boolean) => void
  readOnly?: boolean
  /** Without the Viewed checkbox (for slices in the Guide view). */
  hideViewed?: boolean
  /** How a Markdown or HTML preview is laid out, when it differs from the code's diffStyle */
  previewStyle?: DiffStyle
  /** Told when the card switches between its preview and its code */
  onPreviewChange?: (shown: boolean) => void
}

export const FileDiffCard = memo(function FileDiffCard({
  id,
  fileDiff,
  filePath,
  annotations,
  diffStyle,
  tabSize,
  softWrap,
  viewed,
  onViewedChange,
  onAddComment,
  onDeleteComment,
  onReplyComment,
  onResolveComment,
  onReopenComment,
  onEditComment,
  readOnly = false,
  hideViewed = false,
  previewStyle,
  onPreviewChange,
}: FileDiffCardProps) {
  const theme = useTheme()
  const [pending, setPending] = useState<PendingComment | null>(null)
  const [dragRange, setDragRange] = useState<SelectedLineRange | null>(null)

  // Re-render on scrolling into view: the renderer drops comments on files it hasn't drawn.
  const cardRef = useRef<HTMLDivElement>(null)
  const [, setShownCount] = useState(0)
  useEffect(() => {
    const card = cardRef.current
    if (!card || annotations.length === 0) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) requestAnimationFrame(() => setShownCount((n) => n + 1))
    })
    observer.observe(card)
    return () => observer.disconnect()
  }, [annotations.length])

  // A comment on a line that a later revision left unchanged can fall in the folded "unmodified
  // lines" between hunks, where it would be drawn but never seen. Such a file shows all its lines.
  const commentFolded = useMemo(
    () =>
      !fileDiff.isPartial &&
      annotations.some((a) => {
        const add = a.side === 'additions'
        return !fileDiff.hunks.some((h) => {
          const start = add ? h.additionStart : h.deletionStart
          return a.lineNumber >= start && a.lineNumber < start + (add ? h.additionCount : h.deletionCount)
        })
      }),
    [fileDiff, annotations],
  )

  // SVG cards open on the image, or on the code when they have comments. Markdown and HTML
  // cards open on the code, with their rendered page one click away.
  const svg = filePath.toLowerCase().endsWith('.svg')
  const preview = previewKind(filePath)
  const [showImage, setShowImageState] = useState(() => svg && annotations.length === 0)
  const setShowImage = (shown: boolean) => {
    setShowImageState(shown)
    onPreviewChange?.(shown)
  }
  const imageChange = fileDiff.type === 'new' ? 'added' : fileDiff.type === 'deleted' ? 'deleted' : 'changed'

  const getLineContent = (side: AnnotationSide, lineNumber: number): string => {
    const lines = side === 'additions' ? fileDiff.additionLines : fileDiff.deletionLines
    // Full (non-partial) diffs carry the entire file, so any line — including
    // expanded context outside hunks — can be addressed directly.
    if (!fileDiff.isPartial) {
      return lines[lineNumber - 1] ?? ''
    }
    const startKey = side === 'additions' ? 'additionStart' : 'deletionStart'
    const countKey = side === 'additions' ? 'additionCount' : 'deletionCount'
    const indexKey = side === 'additions' ? 'additionLineIndex' : 'deletionLineIndex'
    for (const hunk of fileDiff.hunks) {
      const start = hunk[startKey]
      const count = hunk[countKey]
      if (lineNumber >= start && lineNumber < start + count) {
        const index = hunk[indexKey] + (lineNumber - start)
        return lines[index] ?? ''
      }
    }
    return ''
  }

  const sendThread = useContext(SendThread)

  /** Saves the comment being written, with the lines it covers. */
  const save = (body: string) => {
    const { side, lineNumber, startLineNumber, startSide } = pending!
    let lineContent: string
    if (startSide && startLineNumber) {
      // Every row from the first line to the last, marked - / + / space.
      const rows = unifiedRows(fileDiff)
      const a = rows.findIndex((r) => r[startSide] === startLineNumber)
      const b = rows.findIndex((r) => r[side] === lineNumber)
      lineContent = rows.slice(a, b + 1).map((r) => `${r.mark} ${r.text}`).join('\n')
    } else {
      const first = startLineNumber ?? lineNumber
      lineContent = Array.from({ length: lineNumber - first + 1 }, (_, i) => getLineContent(side, first + i).replace(/\n$/, '')).join('\n')
    }
    setPending(null)
    return onAddComment(filePath, side, lineNumber, lineContent, body, startLineNumber, startSide)
  }

  const allAnnotations: DiffLineAnnotation<ReviewComment | { _pending: true }>[] = [
    ...annotations,
    ...(pending
      ? [
          {
            side: pending.side,
            lineNumber: pending.lineNumber,
            metadata: { _pending: true as const },
          },
        ]
      : []),
  ]

  return (
    <div ref={cardRef} className={`file-diff-card ${viewed ? 'file-diff-viewed' : ''}`} id={id}>
      {viewed ? (
        <div className="file-diff-viewed-header">
          <span className="file-diff-viewed-name">{filePath}</span>
          <label className="viewed-label viewed-checked" onClick={(e) => e.stopPropagation()}>
            <input
              type="checkbox"
              checked={viewed}
              onChange={(e) => onViewedChange(filePath, e.target.checked)}
            />
            Viewed
          </label>
        </div>
      ) : (
        <>
          <FileDiff<ReviewComment | { _pending: true }>
            fileDiff={fileDiff}
            options={{
              diffStyle,
              stickyHeader: true,
              expansionLineCount: 20,
              expandUnchanged: commentFolded,
              collapsed: showImage,
              enableGutterUtility: !readOnly,
              theme: DIFF_THEME,
              themeType: theme,
              overflow: softWrap ? 'wrap' : 'scroll',
              // The sticky file header sits below anything pinned above it (a walkthrough step's title)
              unsafeCSS: `:host { --diffs-tab-size: ${tabSize}; } [data-diffs-header][data-sticky] { top: var(--crdesk-sticky-top, 0px); } ${LIGHT_DIFF_CSS} ${COMMENT_CSS}`,
              // Dragging across line numbers selects a block; releasing on more than one line opens
              // the comment form for the whole block. A block may start on a removed line and end
              // on an added one; the comment sits under its last line.
              enableLineSelection: !readOnly,
              // The page controls the highlighted lines, so it follows the drag as it moves.
              onLineSelectionStart: setDragRange,
              onLineSelectionChange: setDragRange,
              onLineSelectionEnd: (range) => {
                setDragRange(null)
                if (!range) return
                const side = range.side ?? 'additions'
                const endSide = range.endSide ?? side
                if (endSide === side) {
                  if (range.start === range.end) return
                  setPending({ side, lineNumber: Math.max(range.start, range.end), startLineNumber: Math.min(range.start, range.end) })
                  return
                }
                const rows = unifiedRows(fileDiff)
                const a = rows.findIndex((r) => r[side] === range.start)
                const b = rows.findIndex((r) => r[endSide] === range.end)
                if (a < 0 || b < 0) return
                const [first, last] = a < b ? [{ side, line: range.start }, { side: endSide, line: range.end }] : [{ side: endSide, line: range.end }, { side, line: range.start }]
                setPending({ side: last.side, lineNumber: last.line, startSide: first.side, startLineNumber: first.line })
              },
            }}
            lineAnnotations={allAnnotations}
            selectedLines={dragRange ?? (pending?.startLineNumber ? { start: pending.startLineNumber, side: pending.startSide ?? pending.side, end: pending.lineNumber, endSide: pending.side } : null)}
            renderHeaderPrefix={() => <span className={`file-kind file-kind-${fileDiff.type}`}>{KIND[fileDiff.type]}</span>}
            renderHeaderMetadata={() => (
              <span className="file-meta">
                {svg && (
                  <span className="file-view-switch" role="group" aria-label="Show the SVG as">
                    <button type="button" aria-pressed={showImage} title="Show the image" onClick={() => setShowImage(true)}>
                      <Image size={13} /> Image
                    </button>
                    <button type="button" aria-pressed={!showImage} title="Show the code" onClick={() => setShowImage(false)}>
                      <Code size={13} /> Code
                    </button>
                  </span>
                )}
                {preview && (
                  <span className="file-view-switch" role="group" aria-label="Show the file as">
                    <button type="button" aria-pressed={showImage} title="Show the file rendered" onClick={() => setShowImage(true)}>
                      <Eye size={13} /> Preview
                    </button>
                    <button type="button" aria-pressed={!showImage} title="Show the code" onClick={() => setShowImage(false)}>
                      <Code size={13} /> Code
                    </button>
                  </span>
                )}
                <CopyPath path={filePath} />
                {annotations.length > 0 && (
                  <span className="file-comments" title={`${annotations.length} comment${annotations.length === 1 ? '' : 's'}`}>
                    <MessageSquare size={13} />
                    {annotations.length}
                  </span>
                )}
                {!hideViewed && (
                  <label className="viewed-label" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={viewed}
                      onChange={(e) => onViewedChange(filePath, e.target.checked)}
                    />
                    Viewed
                  </label>
                )}
              </span>
            )}
            renderAnnotation={(annotation) => {
              if ('_pending' in annotation.metadata) {
                return (
                  <CommentForm
                    onSubmit={(body) => void save(body)}
                    onSubmitAndSend={sendThread ? (body) => void save(body).then((c) => sendThread(c.id)) : undefined}
                    onCancel={() => setPending(null)}
                    tip={pending?.startLineNumber ? undefined : <BlockTip />}
                  />
                )
              }
              return (
                <CommentBubble
                  comment={annotation.metadata as ReviewComment}
                  onDelete={onDeleteComment}
                  onReply={onReplyComment}
                  onResolve={onResolveComment}
                  onReopen={onReopenComment}
                  onEdit={onEditComment}
                />
              )
            }}
            renderGutterUtility={(getHoveredLine) => (
              <button
                className="gutter-add-btn"
                onClick={() => {
                  const line = getHoveredLine()
                  if (line) {
                    setPending({ side: line.side, lineNumber: line.lineNumber })
                  }
                }}
              >
                +
              </button>
            )}
          />
          {showImage && (
            <div className="binary-diff-body">
              {preview
                ? <FilePreview filePath={filePath} kind={preview} changeType={imageChange} diffStyle={previewStyle ?? diffStyle} />
                : <ImagePreview filePath={filePath} changeType={imageChange} />}
            </div>
          )}
        </>
      )}
    </div>
  )
})

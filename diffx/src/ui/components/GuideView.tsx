import { createContext, useContext, useMemo } from 'react'
import { parsePatchFiles, type AnnotationSide, type DiffLineAnnotation, type FileDiffMetadata } from '@pierre/diffs'
import { buildGuide, slicePatch, uncoveredLines, type Slice } from '../../guide'
import type { ReviewComment } from '../../types'
import type { BinaryFileInfo } from '../hooks/useDiff'
import { BinaryFileDiff } from './BinaryFileDiff'
import { renderMarkdown } from '../markdown'
import { FileDiffCard } from './FileDiffCard'
import '../styles/guide.css'

/** What a slice needs to render like the Diff view: comments, their actions and display settings. */
export interface SliceContext {
  annotations: Map<string, DiffLineAnnotation<ReviewComment>[]>
  /** Each file's kind of change (and old name) in the whole diff; a slice alone always reads as modified. */
  kinds: Map<string, Pick<FileDiffMetadata, 'type' | 'prevName'>>
  binaryFiles: Map<string, BinaryFileInfo>
  diffStyle: 'split' | 'unified'
  tabSize: (file: string) => number
  softWrap: boolean
  readOnly: boolean
  onAddComment: (filePath: string, side: AnnotationSide, lineNumber: number, lineContent: string, body: string, startLineNumber?: number, startSide?: AnnotationSide) => void
  onDeleteComment: (id: string) => void
  onReplyComment: (id: string, body: string) => void
  onResolveComment: (id: string) => void
  onReopenComment: (id: string) => void
  onEditComment: (id: string, body: string, replyId?: string) => void
}

const Slices = createContext<SliceContext | null>(null)

interface GuideViewProps {
  patch: string
  markdown: string
  slices: SliceContext
}

export function GuideView({ patch, markdown, slices }: GuideViewProps) {
  const guide = useMemo(() => buildGuide(patch, markdown), [patch, markdown])
  const uncovered = uncoveredLines(guide)

  return (
    <Slices.Provider value={slices}>
    <div className="guide">
      {guide.intro && <div className="markdown guide-intro">{renderMarkdown(guide.intro)}</div>}
      {guide.errors.length > 0 && (
        <div className="guide-errors">
          <strong>Walkthrough blocks that match nothing in this diff:</strong>
          <ul>{guide.errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      {guide.steps.map((step, i) => (
        <section className="guide-step" key={`${i}-${step.title}`}>
          <h2 className="guide-step-title">
            <span className="guide-step-number">{i + 1}</span>
            {step.title}
          </h2>
          {step.parts.map((part, j) =>
            part.kind === 'text'
              ? <div className="markdown" key={j}>{renderMarkdown(part.md)}</div>
              : <DiffSlice key={j} slice={part} />,
          )}
        </section>
      ))}
      <details className="guide-more">
        <summary>Other changes ({guide.other.length})</summary>
        {guide.other.length === 0 && <p className="guide-empty">None listed.</p>}
        {guide.other.map((o, i) => (
          <details className="guide-other" key={`${i}-${o.file}`}>
            <summary>
              <code>{o.file}</code>
              {o.note && <span className="guide-note">{o.note}</span>}
            </summary>
            <DiffSlice slice={o} />
          </details>
        ))}
      </details>
      <details className="guide-more">
        <summary className={uncovered ? 'guide-uncovered' : ''}>Not covered ({uncovered})</summary>
        {uncovered === 0 && <p className="guide-empty">Every changed line is in a step or in Other changes.</p>}
        {guide.notCovered.map((s, i) => <DiffSlice key={i} slice={s} />)}
      </details>
    </div>
    </Slices.Provider>
  )
}

/** A slice rendered by the Diff view's renderer: highlighting, and the comments on its lines. */
function DiffSlice({ slice }: { slice: Slice }) {
  const ctx = useContext(Slices)!
  const fileDiff = useMemo(() => {
    const parsed = slice.error ? null : parsePatchFiles(slicePatch(slice))[0]?.files[0] ?? null
    const kind = ctx.kinds.get(slice.file)
    return parsed && kind ? { ...parsed, type: kind.type, prevName: kind.prevName } : parsed
  }, [slice, ctx.kinds])
  const annotations = useMemo(() => {
    const shown = { additions: new Set<number>(), deletions: new Set<number>() }
    for (const r of slice.rows) {
      if (r.n !== undefined) shown.additions.add(r.n)
      if (r.o !== undefined) shown.deletions.add(r.o)
    }
    return (ctx.annotations.get(slice.file) ?? []).filter((a) => shown[a.side].has(a.lineNumber))
  }, [ctx.annotations, slice])

  if (slice.error) return <div className="guide-slice-error"><code>{slice.file}</code> {slice.error}</div>
  const binary = ctx.binaryFiles.get(slice.file)
  if (binary) {
    return (
      <div className="guide-slice">
        <BinaryFileDiff filePath={slice.file} info={binary} viewed={false} onViewedChange={() => {}} hideViewed />
      </div>
    )
  }
  if (!fileDiff) return null
  return (
    <div className="guide-slice">
      <FileDiffCard
        fileDiff={fileDiff}
        filePath={slice.file}
        annotations={annotations}
        diffStyle={ctx.diffStyle}
        tabSize={ctx.tabSize(slice.file)}
        softWrap={ctx.softWrap}
        viewed={false}
        onViewedChange={() => {}}
        onAddComment={ctx.onAddComment}
        onDeleteComment={ctx.onDeleteComment}
        onReplyComment={ctx.onReplyComment}
        onResolveComment={ctx.onResolveComment}
        onReopenComment={ctx.onReopenComment}
        onEditComment={ctx.onEditComment}
        readOnly={ctx.readOnly}
        hideViewed
      />
    </div>
  )
}

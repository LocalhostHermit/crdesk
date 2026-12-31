import { createContext, useContext, useMemo, useState } from 'react'
import { parsePatchFiles, type DiffLineAnnotation, type FileDiffMetadata } from '@pierre/diffs'
import { buildGuide, slicePatch, stepViewedKey, uncoveredLines, type Slice } from '../../guide'
import { NOT_COVERED_ID, OTHER_ID, OVERVIEW_ID, stepId } from './GuideContents'
import type { BinaryFileInfo, CommentActions, DiffStyle, ReviewComment } from '../../types'
import { BinaryFileDiff } from './BinaryFileDiff'
import { renderMarkdown } from '../markdown'
import { FileDiffCard } from './FileDiffCard'
import '../styles/guide.css'

/** What a slice needs to render like the Diff view: comments, their actions and display settings. */
export interface SliceContext extends CommentActions {
  annotations: Map<string, DiffLineAnnotation<ReviewComment>[]>
  /** Each file's kind of change (and old name) in the whole diff; a slice alone always reads as modified. */
  kinds: Map<string, Pick<FileDiffMetadata, 'type' | 'prevName'>>
  binaryFiles: Map<string, BinaryFileInfo>
  diffStyle: DiffStyle
  tabSize: (file: string) => number
  softWrap: boolean
  readOnly: boolean
}

const Slices = createContext<SliceContext | null>(null)

interface GuideViewProps {
  patch: string
  markdown: string
  slices: SliceContext
  isStepViewed: (key: string, hash: string) => boolean
  onStepViewedChange: (key: string, hash: string, viewed: boolean) => void
}

export function GuideView({ patch, markdown, slices, isStepViewed, onStepViewedChange }: GuideViewProps) {
  const guide = useMemo(() => buildGuide(patch, markdown), [patch, markdown])
  const keys = useMemo(() => guide.steps.map(stepViewedKey), [guide])
  const uncovered = uncoveredLines(guide)

  return (
    <Slices.Provider value={slices}>
    <div className={slices.diffStyle === 'split' ? 'guide guide-split' : 'guide'}>
      {guide.intro && (
        <section id={OVERVIEW_ID} className="guide-step guide-overview">
          <h2 className="guide-step-title">
            <span className="guide-step-name">Overview</span>
          </h2>
          <div className="markdown">{renderMarkdown(guide.intro)}</div>
        </section>
      )}
      {guide.errors.length > 0 && (
        <div className="guide-errors">
          <strong>Walkthrough blocks that match nothing in this diff:</strong>
          <ul>{guide.errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      {guide.steps.map((step, i) => {
        const { key, hash } = keys[i]
        const viewed = isStepViewed(key, hash)
        return (
          <section id={stepId(i)} className={viewed ? 'guide-step guide-step-viewed' : 'guide-step'} key={`${i}-${step.title}`}>
            <h2 className="guide-step-title">
              <span className="guide-step-number">{i + 1}</span>
              <span className="guide-step-name">{step.title}</span>
              <label className={viewed ? 'viewed-label viewed-checked' : 'viewed-label'}>
                <input type="checkbox" checked={viewed} onChange={(e) => onStepViewedChange(key, hash, e.target.checked)} />
                Viewed
              </label>
            </h2>
            {/* a viewed step folds to its title, like a viewed file */}
            {!viewed && step.parts.map((part, j) =>
              part.kind === 'text'
                ? <div className="markdown" key={j}>{renderMarkdown(part.md)}</div>
                : <DiffSlice key={j} slice={part} />,
            )}
          </section>
        )
      })}
      <details className="guide-more" id={OTHER_ID}>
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
      <details className="guide-more" id={NOT_COVERED_ID}>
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

  const [previewing, setPreviewing] = useState(false)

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
  // Code is split only when the shown lines remove and add, so neither panel is empty; one column
  // otherwise. A Markdown or HTML preview follows the page's choice, and takes the split width.
  const split = ctx.diffStyle === 'split'
  const twoSided = split && slice.rows.some((r) => r.t === 'del') && slice.rows.some((r) => r.t === 'add')
  const wide = twoSided || (split && previewing)
  return (
    <div className={wide ? 'guide-slice guide-slice-wide' : 'guide-slice'}>
      <FileDiffCard
        fileDiff={fileDiff}
        filePath={slice.file}
        annotations={annotations}
        diffStyle={twoSided ? 'split' : 'unified'}
        previewStyle={ctx.diffStyle}
        onPreviewChange={setPreviewing}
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

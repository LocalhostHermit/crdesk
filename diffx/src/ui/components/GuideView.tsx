import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { parsePatchFiles, type DiffLineAnnotation, type FileDiffMetadata } from '@pierre/diffs'
import { buildGuide, slicePatch, stepViewedKey, uncoveredLines, type Slice } from '../../guide'
import { NOT_COVERED_ID, OTHER_ID, OVERVIEW_ID, stepId } from './GuideContents'
import type { BinaryFileInfo, CommentActions, DiffStyle, ReviewComment } from '../../types'
import { BinaryFileDiff } from './BinaryFileDiff'
import { renderMarkdown } from '../markdown'
import { FileDiffCard } from './FileDiffCard'
import { ChevronLeft, ChevronRight } from 'lucide-react'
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
  /**
   * One-step mode: the page shown, and how to move to another. The pages are the Overview (when
   * the walkthrough has an intro), then each step. Null shows everything on one page.
   */
  page?: number | null
  onPageChange?: (page: number) => void
}

/** J / K move to the next or previous step, unless the reader is typing or holds a modifier */
function useStepKeys(enabled: boolean, onMove: (by: 1 | -1) => void) {
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      // keys typed into a box are the reader's; a checkbox or button with focus doesn't count
      const t = e.target as HTMLElement | null
      const typing = t instanceof HTMLInputElement ? !['checkbox', 'radio', 'button', 'submit'].includes(t.type) : /^(TEXTAREA|SELECT)$/.test(t?.tagName ?? '')
      if (t?.isContentEditable || typing) return
      if (e.key === 'j') onMove(1)
      else if (e.key === 'k') onMove(-1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled, onMove])
}

export function GuideView({ patch, markdown, slices, isStepViewed, onStepViewedChange, page: asked = null, onPageChange }: GuideViewProps) {
  const guide = useMemo(() => buildGuide(patch, markdown), [patch, markdown])
  const keys = useMemo(() => guide.steps.map(stepViewedKey), [guide])
  const uncovered = uncoveredLines(guide)
  const first = guide.intro ? 1 : 0 // the page of step 1
  const pages = first + guide.steps.length
  const oneStep = asked !== null && onPageChange !== undefined && pages > 0
  const page = oneStep ? Math.min(asked, pages - 1) : 0
  const last = page === pages - 1
  const move = useRef((by: 1 | -1) => {})
  move.current = (by) => {
    const next = page + by
    if (oneStep && next >= 0 && next < pages) onPageChange(next)
  }
  const onMove = useMemo(() => (by: 1 | -1) => move.current(by), [])
  useStepKeys(oneStep, onMove)
  // a new step starts at its top
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (oneStep) top.current?.closest('.main-scroll')?.scrollTo({ top: 0 })
  }, [oneStep, page])

  return (
    <Slices.Provider value={slices}>
    <div ref={top} className={slices.diffStyle === 'split' ? 'guide guide-split' : 'guide'}>
      {guide.intro && (!oneStep || page === 0) && (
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
        if (oneStep && first + i !== page) return null
        const { key, hash } = keys[i]
        const viewed = isStepViewed(key, hash)
        return (
          <section id={stepId(i)} className={viewed ? 'guide-step guide-step-viewed' : 'guide-step'} key={`${i}-${step.title}`}>
            <h2 className="guide-step-title" ref={pinBelow}>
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
      {/* one at a time, Other changes and Not covered come after the last step only */}
      {(!oneStep || last) && (
      <>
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
      </>
      )}
      {oneStep && (
        <nav className="guide-step-nav" aria-label="Steps">
          <button className="btn btn-secondary" disabled={page === 0} onClick={() => move.current(-1)} title="Previous (K)">
            <ChevronLeft size={14} /> Previous
          </button>
          <span className="guide-step-count">{page < first ? 'Overview' : `Step ${page - first + 1} of ${guide.steps.length}`}</span>
          <button className="btn btn-primary" disabled={last} onClick={() => move.current(1)} title="Next (J)">
            Next <ChevronRight size={14} />
          </button>
        </nav>
      )}
    </div>
    </Slices.Provider>
  )
}

/**
 * A step's title stays at the top of the pane while its step scrolls; the file headers in the step
 * stick just below it, at its height, which changes when the title wraps.
 */
function pinBelow(title: HTMLElement | null) {
  if (!title) return
  const step = title.parentElement!
  const set = () => step.style.setProperty('--crdesk-sticky-top', `${title.offsetHeight}px`)
  set()
  const observer = new ResizeObserver(set)
  observer.observe(title)
  return () => observer.disconnect()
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

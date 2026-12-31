import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DiffStyle } from '../../types'
import type { BinaryFileInfo } from '../../types'
import { isFenceEnd, renderMarkdown } from '../markdown'

/** Files a card can show rendered as well as as code */
export type PreviewKind = 'markdown' | 'html'

export function previewKind(filePath: string): PreviewKind | null {
  const p = filePath.toLowerCase()
  if (p.endsWith('.md') || p.endsWith('.markdown')) return 'markdown'
  if (p.endsWith('.html') || p.endsWith('.htm')) return 'html'
  return null
}

const src = (filePath: string, version: 'old' | 'new') =>
  `api/file-content?path=${encodeURIComponent(filePath)}&version=${version}`

/** A version of the file as text, or null while loading, or false when it can't be loaded */
function useText(url: string): string | null | false {
  const [text, setText] = useState<string | null | false>(null)
  useEffect(() => {
    let live = true
    setText(null)
    fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => live && setText(t))
      .catch(() => live && setText(false))
    return () => {
      live = false
    }
  }, [url])
  return text
}

function Note({ text }: { text: null | false }) {
  return <div className="file-preview-note">{text === null ? 'Loading…' : "Can't load this version."}</div>
}

function MarkdownVersion({ url }: { url: string }) {
  const text = useText(url)
  if (typeof text !== 'string') return <Note text={text} />
  return <div className="markdown file-preview-markdown">{renderMarkdown(text)}</div>
}

const HEADING = /^#{1,6}\s/
const TOP_ITEM = /^([-*]|\d+\.)\s/

/** Markdown split into blocks at blank lines, headings and top-level list items; a fenced code block stays one block */
function markdownBlocks(text: string): string[] {
  const blocks: string[] = []
  let current: string[] = []
  let fence: string | null = null
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (fence === null && line.trim() === '') {
      if (current.length) blocks.push(current.join('\n'))
      current = []
      continue
    }
    // a heading, and each item of a list that isn't indented, starts a block of its own, so a
    // change to one item marks that item and not the whole list
    if (fence === null && current.length && (HEADING.test(line) || TOP_ITEM.test(line))) {
      blocks.push(current.join('\n'))
      current = []
    }
    if (fence === null && line.startsWith('```')) fence = line.match(/^`+/)![0]
    else if (fence !== null && isFenceEnd(line, fence)) fence = null
    current.push(line)
  }
  if (current.length) blocks.push(current.join('\n'))
  return blocks
}

/** One row of a rendered diff: blocks in both versions, or the blocks a change removed and added */
type BlockRow = { same: string } | { removed: string[]; added: string[] }

/**
 * The blocks of two versions lined up by their longest common sequence, like a diff by lines.
 * Past MAX_CELLS the comparison would be slow, so every block counts as changed.
 */
const MAX_CELLS = 4_000_000
function diffBlocks(before: string[], after: string[]): BlockRow[] {
  const n = before.length
  const m = after.length
  if (n * m > MAX_CELLS) return [{ removed: before, added: after }]
  // lcs[i][j]: length of the longest common sequence of before[i..] and after[j..]
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = before[i] === after[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }
  const rows: BlockRow[] = []
  let change: { removed: string[]; added: string[] } | null = null
  const changed = () => (change ??= (rows.push({ removed: [], added: [] }), rows.at(-1) as { removed: string[]; added: string[] }))
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && before[i] === after[j]) {
      rows.push({ same: before[i] })
      change = null
      i++
      j++
    } else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) {
      changed().added.push(after[j++])
    } else {
      changed().removed.push(before[i++])
    }
  }
  return rows
}

function Blocks({ blocks, kind }: { blocks: string[]; kind?: 'removed' | 'added' }) {
  return (
    <>
      {blocks.map((b, i) => (
        <div className={kind ? `markdown preview-block preview-block-${kind}` : 'markdown preview-block'} key={i}>
          {renderMarkdown(b)}
        </div>
      ))}
    </>
  )
}

/** A Markdown table: its first two lines are the header and the `|---|` rule */
const isTable = (block: string) => {
  const lines = block.split('\n')
  return lines.length >= 2 && lines[0].trimStart().startsWith('|') && /^\|?\s*:?-{2,}/.test(lines[1].trim())
}

type RowKind = 'same' | 'removed' | 'added'

/** A table drawn whole, with each body row marked removed, added or unchanged */
function MarkedTable({ head, rows }: { head: string[]; rows: { line: string; kind: RowKind }[] }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    box.current?.querySelectorAll('tbody tr').forEach((tr, i) => {
      tr.className = rows[i] && rows[i].kind !== 'same' ? `preview-row-${rows[i].kind}` : ''
    })
  }, [rows])
  return <div className="markdown preview-block" ref={box}>{renderMarkdown([...head, ...rows.map((r) => r.line)].join('\n'))}</div>
}

/**
 * One table changed into another: lined up by rows, so only the rows that changed are marked.
 * `side` picks what to draw: both versions merged in one table (unified), or one of them (split).
 */
function TableChange({ before, after, side }: { before: string; after: string; side: 'both' | 'old' | 'new' }) {
  const rows = useMemo(() => {
    const [b, a] = [before.split('\n'), after.split('\n')]
    const out: { line: string; kind: RowKind }[] = []
    for (const r of diffBlocks(b.slice(2), a.slice(2))) {
      if ('same' in r) out.push({ line: r.same, kind: 'same' })
      else {
        if (side !== 'new') out.push(...r.removed.map((line) => ({ line, kind: 'removed' as const })))
        if (side !== 'old') out.push(...r.added.map((line) => ({ line, kind: 'added' as const })))
      }
    }
    return { head: (side === 'old' ? b : a).slice(0, 2), out }
  }, [before, after, side])
  return <MarkedTable head={rows.head} rows={rows.out} />
}

/** A table edited in place: the removed and added blocks are one table each */
const tableEdit = (r: { removed: string[]; added: string[] }) =>
  r.removed.length === 1 && r.added.length === 1 && isTable(r.removed[0]) && isTable(r.added[0])

/**
 * Both versions of a Markdown file rendered, with what changed marked like a diff: removed
 * blocks red, added ones green. Unified shows one column; split puts the old version on the left
 * and the new on the right, each change on the same row.
 */
function MarkdownChanges({ filePath, diffStyle }: { filePath: string; diffStyle: DiffStyle }) {
  const before = useText(src(filePath, 'old'))
  const after = useText(src(filePath, 'new'))
  const rows = useMemo(
    () => (typeof before === 'string' && typeof after === 'string' ? diffBlocks(markdownBlocks(before), markdownBlocks(after)) : null),
    [before, after],
  )
  const box = useRef<HTMLDivElement>(null)
  // the row at the top of the box, kept so that switching split / unified stays on it
  const topRow = useRef<number | null>(null)

  const scrollToRow = (row: number) => {
    const el = box.current?.querySelector(`[data-row="${row}"]`)
    if (!box.current || !el) return
    box.current.scrollTop += el.getBoundingClientRect().top - box.current.getBoundingClientRect().top - 16
  }
  // open on the first change, then stay on the same row when the layout switches
  useLayoutEffect(() => {
    if (!rows) return
    if (topRow.current === null) topRow.current = Math.max(0, rows.findIndex((r) => !('same' in r)))
    scrollToRow(topRow.current)
  }, [rows, diffStyle])
  const onScroll = () => {
    if (!box.current) return
    const top = box.current.getBoundingClientRect().top
    for (const el of box.current.querySelectorAll<HTMLElement>('[data-row]')) {
      if (el.getBoundingClientRect().bottom > top + 16) {
        topRow.current = Number(el.dataset.row)
        return
      }
    }
  }

  if (!rows) return <Note text={before === false || after === false ? false : null} />
  if (diffStyle === 'unified') {
    return (
      <div className="file-preview-markdown preview-unified" ref={box} onScroll={onScroll}>
        {rows.map((r, i) => ('same' in r
          ? <div key={i} data-row={i}><Blocks blocks={[r.same]} /></div>
          : tableEdit(r)
            ? <div key={i} data-row={i}><TableChange before={r.removed[0]} after={r.added[0]} side="both" /></div>
            : <div key={i} data-row={i}><Blocks blocks={r.removed} kind="removed" /><Blocks blocks={r.added} kind="added" /></div>))}
      </div>
    )
  }
  return (
    <div className="file-preview-markdown preview-split" ref={box} onScroll={onScroll}>
      <div className="image-preview-label">Before</div>
      <div className="image-preview-label">After</div>
      {rows.map((r, i) => ('same' in r
        ? [<div key={`${i}o`} data-row={i}><Blocks blocks={[r.same]} /></div>, <div key={`${i}n`}><Blocks blocks={[r.same]} /></div>]
        : tableEdit(r)
          ? [<div key={`${i}o`} data-row={i}><TableChange before={r.removed[0]} after={r.added[0]} side="old" /></div>, <div key={`${i}n`}><TableChange before={r.removed[0]} after={r.added[0]} side="new" /></div>]
          : [<div key={`${i}o`} data-row={i}><Blocks blocks={r.removed} kind="removed" /></div>, <div key={`${i}n`}><Blocks blocks={r.added} kind="added" /></div>]))}
    </div>
  )
}

/**
 * An HTML file drawn in a sandboxed frame: no scripts, and a page of its own origin. The hub also
 * sends it with a policy that blocks every load but inline styles and data: images, so it can't
 * reach the network.
 */
function HtmlVersion({ url, title }: { url: string; title: string }) {
  return <iframe className="file-preview-frame" sandbox="" src={url} title={title} referrerPolicy="no-referrer" />
}

function Version({ kind, filePath, version, title }: { kind: PreviewKind; filePath: string; version: 'old' | 'new'; title: string }) {
  const url = src(filePath, version)
  return kind === 'markdown' ? <MarkdownVersion url={url} /> : <HtmlVersion url={url} title={title} />
}

/**
 * A Markdown or HTML file rendered. An added or deleted file shows its one version. A changed
 * Markdown file shows its changes marked (MarkdownChanges); a changed HTML file shows both
 * versions, side by side in split mode and one above the other in unified.
 */
export function FilePreview({ filePath, kind, changeType, diffStyle }: { filePath: string; kind: PreviewKind; changeType: BinaryFileInfo['type']; diffStyle: DiffStyle }) {
  if (changeType === 'deleted' || changeType === 'added' || changeType === 'untracked') {
    const deleted = changeType === 'deleted'
    return (
      <div className="file-preview">
        <div className={deleted ? 'file-preview-panel file-preview-deleted' : 'file-preview-panel'}>
          <div className={`image-preview-label image-preview-label-${deleted ? 'deleted' : 'added'}`}>{deleted ? 'Deleted' : 'Added'}</div>
          <Version kind={kind} filePath={filePath} version={deleted ? 'old' : 'new'} title={filePath} />
        </div>
      </div>
    )
  }
  if (kind === 'markdown') return <MarkdownChanges filePath={filePath} diffStyle={diffStyle} />
  return (
    <div className={diffStyle === 'split' ? 'file-preview file-preview-compare' : 'file-preview file-preview-stacked'}>
      <div className="file-preview-panel">
        <div className="image-preview-label">Before</div>
        <Version kind={kind} filePath={filePath} version="old" title={`${filePath} (before)`} />
      </div>
      <div className="file-preview-panel">
        <div className="image-preview-label">After</div>
        <Version kind={kind} filePath={filePath} version="new" title={`${filePath} (after)`} />
      </div>
    </div>
  )
}

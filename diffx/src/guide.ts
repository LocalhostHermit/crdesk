/*
 * Walkthrough ("guide") for a CR: markdown written by the agent, with blocks that pull slices of
 * the CR's diff inline. Used by the page (Guide view) and by the hub (coverage check).
 *
 *   intro text
 *   ## Step title                 one step per heading, in story order, any file in any order
 *   text, then a slice:
 *   ```show
 *   file: lib/hub.js
 *   from: const match =           first line containing this (deleted lines are skipped);
 *                                 without it, the top of the file's diff
 *   to: return site.handle(       ... through the next line containing this; or
 *   until: export                 ... up to the line before; neither: to the end of the hunk
 *   ```
 *   ## Other changes              optional, last: small changes, listed, collapsed on the page
 *   ```other
 *   file: lib/config.js           whole file, or from/to/until as above
 *   note: comment lists the new script
 *   ```
 *
 * Slices are picked by text, not line numbers, so they survive small edits. Every changed line
 * should be in a `show` or `other` block; the rest is reported as not covered.
 */

export type RowType = 'hunk' | 'ctx' | 'add' | 'del'
export interface Row {
  t: RowType
  o?: number
  n?: number
  /** For an added line, the old line it comes after; for a deleted line, the new one. */
  at?: number
  s: string
}

export interface Slice {
  file: string
  rows: Row[]
  error?: string
}

export type StepPart = { kind: 'text'; md: string } | ({ kind: 'show' } & Slice)

export interface GuideStep {
  title: string
  parts: StepPart[]
}

export interface OtherChange extends Slice {
  note: string
}

export interface Guide {
  intro: string
  steps: GuideStep[]
  other: OtherChange[]
  notCovered: Slice[]
  errors: string[]
}

const OTHER_HEADING = /^other changes$/i
const CLOSER = /^\s*[}\])]+(\(\))?[;,)]*\s*$/
const BLOCK = /^```(show|other)\s*\n([\s\S]*?)^```\s*$/gm

/** Unified diff -> rows per file path (the new path). */
export function parseDiff(patch: string): Map<string, Row[]> {
  const files = new Map<string, Row[]>()
  let rows: Row[] | null = null
  let o = 0
  let n = 0
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = / b\/(.+)$/.exec(line)
      rows = []
      files.set(m ? m[1] : line, rows)
      continue
    }
    if (!rows) continue
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (h) {
      o = Number(h[1])
      n = Number(h[2])
      rows.push({ t: 'hunk', s: line })
      continue
    }
    if (line.startsWith('+++ ') || line.startsWith('--- ')) continue
    const c = line[0]
    const s = line.slice(1)
    if (c === '+') rows.push({ t: 'add', n: n++, at: o - 1, s })
    else if (c === '-') rows.push({ t: 'del', o: o++, at: n - 1, s })
    else if (c === ' ') rows.push({ t: 'ctx', o: o++, n: n++, s })
  }
  return files
}

function findRow(rows: Row[], start: number, needle: string): number {
  for (let i = start; i < rows.length; i++) {
    const r = rows[i]
    if (r.t !== 'del' && r.t !== 'hunk' && r.s.includes(needle)) return i
  }
  return -1
}

interface Selector {
  file?: string
  from?: string
  to?: string
  until?: string
  note?: string
}

function parseSelector(body: string): Selector {
  const sel: Selector = {}
  for (const line of body.split('\n')) {
    const m = /^(file|from|to|until|note):\s?(.*)$/.exec(line)
    if (m) sel[m[1] as keyof Selector] = m[2].trim()
  }
  return sel
}

/** Row indexes [a, b] a selector picks in its file, or an error. */
function resolve(files: Map<string, Row[]>, sel: Selector): { file: string; a: number; b: number; rows: Row[] } | { file: string; error: string } {
  const file = sel.file ?? ''
  const rows = files.get(file)
  if (!file) return { file, error: 'missing "file:"' }
  if (!rows) return { file, error: `${file} is not in this CR's diff` }
  if (!sel.from && !sel.to && !sel.until) return { file, rows, a: 0, b: rows.length - 1 }
  // Without "from", the range starts at the file's first line.
  let a = Math.max(0, rows.findIndex((r) => r.t !== 'hunk'))
  if (sel.from) {
    a = findRow(rows, 0, sel.from)
    if (a < 0) return { file, error: `${file}: no line containing ${JSON.stringify(sel.from)}` }
  }
  const after = sel.from ? ' after "from"' : ''
  let b: number
  if (sel.to) {
    b = findRow(rows, a, sel.to)
    if (b < 0) return { file, error: `${file}: no line containing ${JSON.stringify(sel.to)}${after}` }
  } else if (sel.until) {
    const u = findRow(rows, sel.from ? a + 1 : 0, sel.until)
    if (u < 0) return { file, error: `${file}: no line containing ${JSON.stringify(sel.until)}${after}` }
    if (u <= a) return { file, error: `${file}: nothing before the line containing ${JSON.stringify(sel.until)}` }
    b = u - 1
    while (b > a && rows[b].t === 'hunk') b--
  } else {
    b = a
    while (b + 1 < rows.length && rows[b + 1].t !== 'hunk') b++
  }
  // Take the deleted lines the first line replaced, and closing brackets that end the block.
  while (a > 0 && rows[a - 1].t === 'del') a--
  while (b + 1 < rows.length && rows[b + 1].t !== 'hunk' && CLOSER.test(rows[b + 1].s)) b++
  return { file, rows, a, b }
}

/** Split markdown into text and ```show / ```other blocks, in order. */
function splitBlocks(md: string): ({ kind: 'text'; md: string } | { kind: 'show' | 'other'; sel: Selector })[] {
  const out: ({ kind: 'text'; md: string } | { kind: 'show' | 'other'; sel: Selector })[] = []
  let last = 0
  for (const m of md.matchAll(BLOCK)) {
    const text = md.slice(last, m.index).trim()
    if (text) out.push({ kind: 'text', md: text })
    out.push({ kind: m[1] as 'show' | 'other', sel: parseSelector(m[2]) })
    last = m.index! + m[0].length
  }
  const rest = md.slice(last).trim()
  if (rest) out.push({ kind: 'text', md: rest })
  return out
}

export function buildGuide(patch: string, markdown: string): Guide {
  const files = parseDiff(patch)
  const covered = new Map<string, Set<number>>()
  const errors: string[] = []

  const take = (sel: Selector, where: string): Slice => {
    const r = resolve(files, sel)
    if ('error' in r) {
      errors.push(`${where}: ${r.error}`)
      return { file: r.file, rows: [], error: r.error }
    }
    if (!covered.has(r.file)) covered.set(r.file, new Set())
    for (let i = r.a; i <= r.b; i++) covered.get(r.file)!.add(i)
    return { file: r.file, rows: r.rows.slice(r.a, r.b + 1) }
  }

  const sections = markdown.split(/^## +/m)
  const intro = sections[0].trim()
  const steps: GuideStep[] = []
  const other: OtherChange[] = []
  for (const section of sections.slice(1)) {
    const nl = section.indexOf('\n')
    const title = (nl < 0 ? section : section.slice(0, nl)).trim()
    const body = nl < 0 ? '' : section.slice(nl + 1)
    if (OTHER_HEADING.test(title)) {
      for (const part of splitBlocks(body)) {
        if (part.kind === 'text') continue
        other.push({ ...take(part.sel, 'Other changes'), note: part.sel.note ?? '' })
      }
      continue
    }
    const parts: StepPart[] = splitBlocks(body).map((p) =>
      p.kind === 'text' ? p : { kind: 'show' as const, ...take(p.sel, `"${title}"`) })
    steps.push({ title, parts })
  }

  const notCovered: Slice[] = []
  for (const [file, rows] of files) {
    const seen = covered.get(file) ?? new Set<number>()
    let run: Row[] = []
    const flush = () => {
      if (run.some((r) => r.t === 'add' || r.t === 'del')) notCovered.push({ file, rows: run })
      run = []
    }
    rows.forEach((row, i) => {
      const changed = row.t === 'add' || row.t === 'del'
      if (changed && !seen.has(i)) run.push(row)
      else flush()
    })
    flush()
  }

  return { intro, steps, other, notCovered, errors }
}

/**
 * A slice as a unified diff of its own (one hunk per contiguous run of rows), so the page can
 * render it with the same diff renderer as the Diff view.
 */
export function slicePatch(slice: Slice): string {
  const hunks: Row[][] = [[]]
  for (const r of slice.rows) {
    if (r.t === 'hunk') hunks.push([])
    else hunks[hunks.length - 1].push(r)
  }
  const out = [`diff --git a/${slice.file} b/${slice.file}`, `--- a/${slice.file}`, `+++ b/${slice.file}`]
  for (const rows of hunks.filter((h) => h.length)) {
    const old = rows.filter((r) => r.t !== 'add')
    const neu = rows.filter((r) => r.t !== 'del')
    // A side with no lines (a new or deleted file, or a pure insertion) names the line before: 0 at the top.
    const oStart = old.length ? old[0].o! : Math.max(0, rows[0].at ?? 0)
    const nStart = neu.length ? neu[0].n! : Math.max(0, rows[0].at ?? 0)
    out.push(`@@ -${oStart},${old.length} +${nStart},${neu.length} @@`)
    for (const r of rows) out.push(`${r.t === 'add' ? '+' : r.t === 'del' ? '-' : ' '}${r.s}`)
  }
  return out.join('\n') + '\n'
}

/** Changed lines of the diff that the guide doesn't account for. */
export function uncoveredLines(guide: Guide): number {
  return guide.notCovered.reduce((sum, s) => sum + s.rows.length, 0)
}

/**
 * What a step's Viewed tick is saved under: `key` names the step by its title, and `hash` stands
 * for the lines it shows, so a revision that changes those lines clears the tick.
 */
export function stepViewedKey(step: GuideStep): { key: string; hash: string } {
  let text = ''
  for (const part of step.parts) {
    if (part.kind !== 'show') continue
    text += `\u0000${part.file}\u0000`
    for (const r of part.rows) text += `${r.t} ${r.s}\n`
  }
  // FNV-1a, 32-bit: a short fingerprint, not a security check
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return { key: `guide-step:${step.title}`, hash: `s${(h >>> 0).toString(16)}` }
}

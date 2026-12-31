import type { ReactNode } from 'react'
import { MermaidDiagram } from './components/MermaidDiagram'

// A small Markdown renderer for CR descriptions: headings, paragraphs, nested lists, fenced code,
// tables, inline code, bold and links. It builds React elements only, never raw HTML, so a
// description can't inject markup or scripts into the page. A ```mermaid block is drawn as a
// diagram by MermaidDiagram, which keeps to the same rule.

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))/g
const SAFE_URL = /^(https?:|mailto:)/i

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const token = m[0]
    const key = out.length
    if (m[1]) out.push(<code key={key}>{token.slice(1, -1)}</code>)
    else if (m[2]) out.push(<strong key={key}>{inline(token.slice(2, -2))}</strong>)
    else {
      const [, label, url] = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)!
      out.push(SAFE_URL.test(url)
        ? <a key={key} href={url} target="_blank" rel="noreferrer">{inline(label)}</a>
        : inline(label))
    }
    last = m.index + token.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const LIST_ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/
const TABLE_RULE = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

interface ListItem { indent: number; ordered: boolean; start: number; text: string; children: ListItem[] }

function renderList(items: ListItem[], key: number): ReactNode {
  const Tag = items[0].ordered ? 'ol' : 'ul'
  // an ordered list keeps its first number, so a list shown in parts still counts on
  return (
    <Tag key={key} start={items[0].ordered && items[0].start !== 1 ? items[0].start : undefined}>
      {items.map((item, i) => (
        <li key={i}>
          {inline(item.text)}
          {item.children.length > 0 && renderList(item.children, 0)}
        </li>
      ))}
    </Tag>
  )
}

function cells(row: string): string[] {
  return row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
}

/** Whether `line` closes a code block opened with `fence` (a run of backticks) */
export function isFenceEnd(line: string, fence: string): boolean {
  const run = line.match(/^(`+)\s*$/)
  return run !== null && run[1].length >= fence.length
}

export function renderMarkdown(source: string): ReactNode[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const key = blocks.length

    if (line.trim() === '') { i++; continue }

    if (line.startsWith('```')) {
      // a fence ends at a line of at least as many backticks, so ```` can hold a ``` example
      const fence = line.match(/^`+/)![0]
      const code: string[] = []
      i++
      while (i < lines.length && !isFenceEnd(lines[i], fence)) code.push(lines[i++])
      i++
      blocks.push(line.slice(fence.length).trim() === 'mermaid'
        ? <MermaidDiagram key={key} source={code.join('\n')} />
        : <pre key={key}><code>{code.join('\n')}</code></pre>)
      continue
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/)
    if (heading) {
      const level = Math.min(heading[1].length + 1, 6)
      const Tag = `h${level}` as 'h2'
      blocks.push(<Tag key={key}>{inline(heading[2])}</Tag>)
      i++
      continue
    }

    if (line.trimStart().startsWith('|') && TABLE_RULE.test(lines[i + 1] ?? '')) {
      const head = cells(line)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i].trimStart().startsWith('|')) rows.push(cells(lines[i++]))
      blocks.push(
        <table key={key}>
          <thead><tr>{head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
          <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody>
        </table>,
      )
      continue
    }

    if (LIST_ITEM.test(line)) {
      const roots: ListItem[] = []
      const stack: ListItem[] = []
      while (i < lines.length) {
        const m = lines[i].match(LIST_ITEM)
        if (m) {
          const item: ListItem = { indent: m[1].length, ordered: /\d/.test(m[2]), start: parseInt(m[2], 10) || 1, text: m[3], children: [] }
          while (stack.length && stack[stack.length - 1].indent >= item.indent) stack.pop()
          ;(stack.length ? stack[stack.length - 1].children : roots).push(item)
          stack.push(item)
          i++
        } else if (lines[i].trim() !== '' && /^\s+/.test(lines[i]) && stack.length) {
          stack[stack.length - 1].text += ' ' + lines[i].trim()
          i++
        } else break
      }
      blocks.push(renderList(roots, key))
      continue
    }

    const para: string[] = []
    while (
      i < lines.length && lines[i].trim() !== '' && !lines[i].startsWith('```') &&
      !/^#{1,6}\s/.test(lines[i]) && !LIST_ITEM.test(lines[i]) &&
      !(lines[i].trimStart().startsWith('|') && TABLE_RULE.test(lines[i + 1] ?? ''))
    ) para.push(lines[i++].trim())
    blocks.push(<p key={key}>{inline(para.join(' ').replace(/^>\s?/, ''))}</p>)
  }
  return blocks
}

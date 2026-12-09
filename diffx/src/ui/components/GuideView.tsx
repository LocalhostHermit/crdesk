import { useMemo } from 'react'
import { buildGuide, uncoveredLines, type Row, type Slice } from '../../guide'
import { renderMarkdown } from '../markdown'
import '../styles/guide.css'

interface GuideViewProps {
  patch: string
  markdown: string
}

export function GuideView({ patch, markdown }: GuideViewProps) {
  const guide = useMemo(() => buildGuide(patch, markdown), [patch, markdown])
  const uncovered = uncoveredLines(guide)

  return (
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
  )
}

const SIGN: Record<Row['t'], string> = { add: '+', del: '-', ctx: ' ', hunk: '' }

function DiffSlice({ slice }: { slice: Slice }) {
  if (slice.error) return <div className="guide-slice-error"><code>{slice.file}</code> {slice.error}</div>
  return (
    <div className="guide-slice">
      <div className="guide-slice-file">{slice.file}</div>
      <table>
        <tbody>
          {slice.rows.map((r, i) =>
            r.t === 'hunk'
              ? <tr className="guide-row-hunk" key={i}><td colSpan={4}>⋯</td></tr>
              : (
                <tr className={`guide-row-${r.t}`} key={i}>
                  <td className="guide-num">{r.o ?? ''}</td>
                  <td className="guide-num">{r.n ?? ''}</td>
                  <td className="guide-sign">{SIGN[r.t]}</td>
                  <td className="guide-code">{r.s}</td>
                </tr>
              ),
          )}
        </tbody>
      </table>
    </div>
  )
}

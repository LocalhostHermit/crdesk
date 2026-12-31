import type { TourStep } from './Tour'

const p = (text: React.ReactNode) => <p>{text}</p>

/** A pointer dragging down line numbers while the rows light up, on a loop. */
function DragLines() {
  const widths = [90, 140, 110, 160, 70, 120]
  return (
    <div className="tour-drag" aria-hidden>
      {widths.map((w, i) => (
        <div key={i} className="tour-drag-row">
          <span>{12 + i}</span>
          <i style={{ width: w }} />
        </div>
      ))}
      <div className="tour-drag-hl" />
      <svg className="tour-drag-ptr" viewBox="0 0 24 24">
        <path d="M5 3l14 8-6 1.5L10 19z" />
      </svg>
    </div>
  )
}

/** The CR page's tour. `toDiff` shows the Diff view for the steps about it. */
export function crTourSteps({ hasGuide, toDiff }: { hasGuide: boolean; toDiff: () => void }): TourStep[] {
  return [
    {
      target: '.toolbar-chips',
      title: "What you're reviewing",
      body: p('The repo, the branch holding the commits, and the revision. When the agent sends a fix, pick an earlier revision here to see only what changed since.'),
    },
    ...(hasGuide
      ? [{
          target: '.view-bar .vc-seg',
          title: 'Guide or Diff',
          body: p(<><b>Guide</b> is the agent's walkthrough, in the order the change makes sense. <b>Diff</b> is every file, in full.</>),
        }]
      : []),
    {
      target: '.file-diff-card',
      title: 'Comment on code',
      beside: true,
      before: toDiff,
      body: (
        <>
          {p(<>Hover a line and click <b>+</b> to comment on it.</>)}
          {p(<>For several lines, <b>drag down the line numbers</b>, then let go.</>)}
          <DragLines />
        </>
      ),
    },
    {
      target: '.view-bar .vc-icon[title="Description and chat"]',
      title: 'Description and chat',
      body: p('What the change is for and how it was tested, written by the agent. The Chat tab is for questions about the whole CR; the agent answers there.'),
    },
    {
      target: '.ct',
      title: 'Every comment in one place',
      body: p("Click a comment to jump to it. Resolve a thread when you're happy with the answer; only you can."),
      ghost: (_w, h) => ({ left: 12, top: h - 62, width: 240, height: 50 }),
      ghostBody: p("Once you comment, every thread is listed in this corner. Click one to jump to it, and resolve it when you're happy with the answer; only you can."),
    },
    {
      target: '.review-controls',
      title: 'Decide',
      body: p(<><b>Approve</b> or <b>Request changes</b>. The agent is waiting and picks it up straight away. Nothing is pushed until you approve.</>),
    },
    { target: '.tour-help', title: 'Take the tour again', body: p('This button replays the tour any time.') },
  ]
}

import { useState } from 'react'
import { Ban, Check, ChevronDown, ChevronRight, MessageSquare, Search } from 'lucide-react'
import { type Cr, crKey, useCrs } from './api'
import { ThemeToggle } from '../ui/components/ThemeToggle'
import { ScrollTop } from '../ui/components/ScrollTop'
import { fullTime } from '../ui/utils'
import { UpdateToast } from '../ui/components/UpdateToast'
import { GetStarted } from './GetStarted'
import { Tour, TourWelcome, type TourStep } from '../ui/tour/Tour'
import { useTour } from '../ui/tour/useTour'
import { HelpButton } from '../ui/tour/HelpButton'

type TabKey = 'all' | 'review' | 'changes' | 'approved' | 'shipped' | 'cancelled'

const shipped = (cr: Cr) => cr.status === 'shipped'
const cancelled = (cr: Cr) => cr.status === 'cancelled'
const open = (cr: Cr) => cr.status === 'open'
const waiting = (cr: Cr) => open(cr) && (cr.review === 'pending' || cr.review === 'stale')
/** Tabs of CRs that are out of review, newest first, shown a page at a time. */
const closedTab = (tab: TabKey) => tab === 'shipped' || tab === 'cancelled'

const TABS: { key: TabKey; label: string; match: (cr: Cr) => boolean }[] = [
  { key: 'all', label: 'All', match: open },
  { key: 'review', label: 'Needs review', match: waiting },
  { key: 'changes', label: 'Changes requested', match: (cr) => open(cr) && cr.review === 'changes' },
  { key: 'approved', label: 'Approved', match: (cr) => open(cr) && cr.review === 'approved' },
  { key: 'shipped', label: 'Shipped', match: shipped },
  { key: 'cancelled', label: 'Cancelled', match: cancelled },
]

const TAB_KEY = 'reviews-filter'
const COLLAPSED_KEY = 'home-collapsed-repos'
/** Approved, unshipped CRs of a repo beyond this many fold into one row. */
const APPROVED_FOLD = 5
/** Shipped CRs shown per repo before "show more", and how many more each click adds. */
const SHIPPED_PAGE = 5

const TOUR: TourStep[] = [
  {
    target: '.home-tabs',
    title: 'Find CRs by state',
    body: <p><b>All</b> is everything still in review. The other tabs narrow it to what needs your review, what you sent back and what you approved, or show what has shipped or was cancelled.</p>,
  },
  {
    target: '.repo-card-h',
    title: 'One card per repo',
    body: <p>Each repo the hub serves gets a card with a count of its CRs. Click the header to fold it away.</p>,
  },
  {
    target: '.repo-card .home-row:not(.home-fold)',
    title: 'Open a CR',
    body: <p>A CR is one change from your agent: a range of commits. The row shows its state, revision, size and open threads. Click it to review.</p>,
  },
  { target: '.home-search', title: 'Search', body: <p>Find a CR by its title or number.</p> },
  { target: '.tour-help', title: 'Take the tour again', body: <p>This button replays the tour any time.</p> },
]

function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

function initialTab(): TabKey {
  const saved = localStorage.getItem(TAB_KEY)
  return TABS.some((t) => t.key === saved) ? (saved as TabKey) : 'all'
}

const latest = (cr: Cr) => cr.revisions[cr.revisions.length - 1]
/** Waiting on you first, then changes requested, then approved; newest first within each. */
const rank = (cr: Cr) => (waiting(cr) ? 0 : cr.review === 'changes' ? 1 : 2)
const byAttention = (a: Cr, b: Cr) => rank(a) - rank(b) || Date.parse(latest(b).createdAt) - Date.parse(latest(a).createdAt)
const closedAt = (cr: Cr) => Date.parse(cr.shippedAt ?? cr.cancelledAt ?? '')
const byClosed = (a: Cr, b: Cr) => closedAt(b) - closedAt(a)

/** A home folder shown as ~. */
const tidyPath = (p: string) => p.replace(/^(\/home|\/Users)\/[^/]+/, '~')

export function Home() {
  const { data, isLoading } = useCrs()
  const crs = data?.crs ?? []
  const repos = data?.repos ?? []
  const [tab, setTab] = useState<TabKey>(initialTab)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]')))
  const [shownShipped, setShownShipped] = useState<Record<string, number>>({})
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set())
  const tour = useTour('tourHomeSeen', !isLoading && crs.length > 0)

  const choose = (key: TabKey) => {
    setTab(key)
    localStorage.setItem(TAB_KEY, key)
  }
  const toggle = (repo: string) => {
    const next = new Set(collapsed)
    if (next.has(repo)) next.delete(repo)
    else next.add(repo)
    setCollapsed(next)
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]))
  }

  const q = query.trim().toLowerCase()
  const found = (cr: Cr) => !q || `cr-${cr.id} ${cr.id} ${cr.title} ${cr.repo}`.toLowerCase().includes(q)
  const match = TABS.find((t) => t.key === tab)!.match
  const inTab = crs.filter((cr) => match(cr) && found(cr))

  // Repos with something waiting on you come first, then those with changes requested.
  const need = (key: string) => {
    const mine = crs.filter((cr) => cr.repo === key)
    return mine.filter(waiting).length * 1000 + mine.filter((cr) => open(cr) && cr.review === 'changes').length
  }
  const ordered = [...repos].sort((a, b) => need(b.key) - need(a.key) || a.key.localeCompare(b.key))
  // A repo shows when it has CRs in this tab; on All, every repo shows (an empty one as one line).
  const cards = ordered.filter((r) => inTab.some((cr) => cr.repo === r.key) || (tab === 'all' && !q))

  return (
    <div className="home">
      <header className="home-header">
        <span className="wordmark">
          cr<span>desk</span>
        </span>
        <label className="home-search">
          <Search size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter by title, CR or repo…" />
        </label>
        <HelpButton onClick={tour.replay} />
        <ThemeToggle />
      </header>
      <main className="home-main">
        <div className="home-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.key} role="tab" className={`home-tab${t.key === tab ? ' on' : ''}`} aria-selected={t.key === tab} onClick={() => choose(t.key)}>
              {t.label}
              <b>{crs.filter(t.match).length}</b>
            </button>
          ))}
        </div>
        {!isLoading && crs.length === 0 ? (
          <GetStarted />
        ) : (
          <>
            <div className="home-colhead">
              <span>State</span>
              <span>Change request</span>
              <span className="home-c-rev">Revision</span>
              <span className="home-c-size">Size</span>
              <span className="home-c-thr">Threads</span>
              <span className="home-c-ago">{tab === 'shipped' ? 'Shipped' : tab === 'cancelled' ? 'Cancelled' : 'Updated'}</span>
            </div>
            {cards.length === 0 && <p className="home-empty">{isLoading ? 'Loading…' : 'Nothing here.'}</p>}
            {cards.map((repo) => {
              const all = crs.filter((cr) => cr.repo === repo.key)
              let rows = inTab.filter((cr) => cr.repo === repo.key).sort(closedTab(tab) ? byClosed : byAttention)
              const expanded = rows.length > 0 && !collapsed.has(repo.key)
              let fold = 0
              let more = 0
              if (closedTab(tab)) {
                const limit = shownShipped[repo.key] ?? SHIPPED_PAGE
                more = rows.length - limit
                rows = rows.slice(0, limit)
              } else if (!unfolded.has(repo.key)) {
                const approved = rows.filter((cr) => cr.review === 'approved')
                if (approved.length > APPROVED_FOLD) {
                  fold = approved.length
                  rows = rows.filter((cr) => cr.review !== 'approved')
                }
              }
              return (
                <section className="repo-card" key={repo.key}>
                  <button className="repo-card-h" onClick={() => rows.length && toggle(repo.key)} aria-expanded={expanded}>
                    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <b>{repo.key}</b>
                    <span className="repo-path" title={repo.path}>
                      {tidyPath(repo.path)}
                    </span>
                    <Summary crs={all} onShipped={() => choose('shipped')} />
                  </button>
                  {expanded && (
                    <>
                      {rows.map((cr) => (
                        <Row key={crKey(cr)} cr={cr} openThreads={cr.openThreads} />
                      ))}
                      {fold > 0 && (
                        <button className="home-row home-fold" onClick={() => setUnfolded(new Set(unfolded).add(repo.key))}>
                          <span>
                            <span className="home-state approved">
                              <span className="dot" />
                              Approved
                            </span>
                          </span>
                          <span>
                            <b>{fold} approved CRs</b> not shipped yet <span className="home-link">show</span>
                          </span>
                        </button>
                      )}
                      {more > 0 && (
                        <button
                          className="home-row home-fold"
                          onClick={() => setShownShipped({ ...shownShipped, [repo.key]: (shownShipped[repo.key] ?? SHIPPED_PAGE) + 20 })}
                        >
                          <span />
                          <span>
                            {more} older <span className="home-link">show more</span>
                          </span>
                        </button>
                      )}
                    </>
                  )}
                </section>
              )
            })}
          </>
        )}
      </main>
      {tour.welcome && (
        <TourWelcome title="Welcome to crdesk" onStart={tour.start} onSkip={tour.close}>
          <p>Review your coding agent's work here instead of on GitHub. Each change request (CR) is a range of commits with a diff, a walkthrough, comments and Approve / Request changes.</p>
          <p>The tour takes about a minute.</p>
        </TourWelcome>
      )}
      {tour.running && <Tour steps={TOUR} onClose={tour.close} />}
      <ScrollTop />
      <UpdateToast />
    </div>
  )
}

/** A repo's counts: to review, changes requested, approved (not shipped), shipped. */
function Summary({ crs, onShipped }: { crs: Cr[]; onShipped: () => void }) {
  const n = (f: (cr: Cr) => boolean) => crs.filter(f).length
  const parts: [number, string, string][] = [
    [n(waiting), 'attention', 'to review'],
    [n((cr) => open(cr) && cr.review === 'changes'), 'danger', 'changes requested'],
    [n((cr) => open(cr) && cr.review === 'approved'), 'success', 'approved'],
  ]
  const ship = n(shipped)
  return (
    <span className="repo-summary">
      {parts
        .filter(([k]) => k)
        .map(([k, cls, label]) => (
          <span key={cls} className={`repo-count ${cls}`}>
            <span className="dot" />
            {k} {label}
          </span>
        ))}
      {ship > 0 && (
        <span
          className="repo-count shipped"
          role="link"
          onClick={(e) => {
            e.stopPropagation()
            onShipped()
          }}
        >
          {ship} shipped
        </span>
      )}
    </span>
  )
}

const STATE: Record<Cr['review'], [string, string]> = {
  pending: ['attention', 'Needs review'],
  stale: ['attention', 'Changed since approval'],
  changes: ['danger', 'Changes requested'],
  approved: ['approved', 'Approved'],
}

function Row({ cr, openThreads }: { cr: Cr; openThreads?: number }) {
  const rev = latest(cr)
  const href = `${cr.base}cr/${cr.id}/`
  const isShipped = shipped(cr)
  const [cls, label] = STATE[cr.review]
  const total = rev.additions + rev.deletions
  const when = (isShipped && cr.shippedAt) || (cancelled(cr) && cr.cancelledAt) || rev.createdAt
  return (
    <a className={`home-row${waiting(cr) ? ' attn' : ''}`} href={href}>
      <span>
        {isShipped ? (
          <span className="home-state shipped">
            <Check size={12} />
            Shipped
          </span>
        ) : cancelled(cr) ? (
          <span className="home-state shipped">
            <Ban size={12} />
            Cancelled
          </span>
        ) : (
          <span className={`home-state ${cls}`}>
            <span className="dot" />
            {label}
          </span>
        )}
      </span>
      <span className="home-title">
        <span className="home-id">CR-{cr.id}</span>
        {cr.title}
      </span>
      <span className="home-c-rev">rev {rev.n}</span>
      <span className="home-c-size" title={`${rev.files} file${rev.files === 1 ? '' : 's'}`}>
        <span className="home-add">+{rev.additions}</span> <span className="home-del">−{rev.deletions}</span>
        {total > 0 && (
          <span className="home-bar" style={{ width: Math.min(60, 14 + Math.log2(total + 1) * 6) }}>
            <i style={{ width: `${(rev.additions / total) * 100}%` }} />
          </span>
        )}
      </span>
      <span className={`home-c-thr${openThreads ? ' on' : ''}`} title={openThreads ? `${openThreads} open thread${openThreads === 1 ? '' : 's'}` : undefined}>
        {openThreads ? (
          <>
            <MessageSquare size={13} />
            {openThreads}
          </>
        ) : null}
      </span>
      <span className="home-c-ago" title={fullTime(Date.parse(when))}>
        {ago(when)}
      </span>
    </a>
  )
}


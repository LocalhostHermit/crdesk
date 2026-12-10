import { useState } from 'react'
import type { ReviewState } from '../ui/hooks/useReview'
import { type Cr, crKey, useCrs, useOpenThreadCounts } from './api'
import { ThemeToggle } from '../ui/components/ThemeToggle'
import { ScrollTop } from '../ui/components/ScrollTop'
import { fullTime } from '../ui/utils'
import { UpdateToast } from '../ui/components/UpdateToast'

const LABEL: Record<ReviewState, string> = {
  pending: 'Not reviewed',
  approved: 'Approved',
  changes: 'Changes requested',
  stale: 'Changed since approval',
}

type FilterKey = 'all' | 'review' | 'changes' | 'approved'

const FILTERS: { key: FilterKey; label: string; match: (cr: Cr) => boolean }[] = [
  { key: 'all', label: 'All', match: () => true },
  { key: 'review', label: 'Needs review', match: (cr) => cr.review === 'pending' || cr.review === 'stale' },
  { key: 'changes', label: 'Changes requested', match: (cr) => cr.review === 'changes' },
  { key: 'approved', label: 'Approved', match: (cr) => cr.review === 'approved' },
]

const FILTER_KEY = 'reviews-filter'

function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

function initialFilter(): FilterKey {
  const saved = localStorage.getItem(FILTER_KEY)
  return FILTERS.some((f) => f.key === saved) ? (saved as FilterKey) : 'all'
}

export function Home() {
  const { data: crs = [], isLoading } = useCrs()
  const openThreads = useOpenThreadCounts(crs)
  const [filter, setFilter] = useState<FilterKey>(initialFilter)

  const choose = (key: FilterKey) => {
    setFilter(key)
    localStorage.setItem(FILTER_KEY, key)
  }

  const match = FILTERS.find((f) => f.key === filter)!.match
  const updated = (cr: Cr) => Date.parse(cr.revisions[cr.revisions.length - 1].createdAt)
  const shown = crs.filter(match).sort((a, b) => updated(b) - updated(a))

  return (
    <div className="home">
      <header className="home-header">
        <h1>Code reviews</h1>
        <ThemeToggle />
      </header>
      <main className="home-main">
        <div className="home-filters">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              className={`btn btn-sm${f.key === filter ? ' btn-active' : ''}`}
              aria-pressed={f.key === filter}
              onClick={() => choose(f.key)}
            >
              {f.label}
              <span className="home-count">{crs.filter(f.match).length}</span>
            </button>
          ))}
        </div>
        <table className="home-table">
          <thead>
            <tr>
              <th>CR</th>
              <th>Repo</th>
              <th>Title</th>
              <th>Status</th>
              <th>Revision</th>
              <th>Size</th>
              <th>Open threads</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={8} className="home-empty">
                  {isLoading ? 'Loading…' : crs.length ? 'Nothing here.' : 'No CRs yet.'}
                </td>
              </tr>
            ) : (
              shown.map((cr) => <Row key={crKey(cr)} cr={cr} openThreads={openThreads.get(crKey(cr))} />)
            )}
          </tbody>
        </table>
      </main>
      <ScrollTop />
      <UpdateToast />
    </div>
  )
}

function Row({ cr, openThreads }: { cr: Cr; openThreads?: number }) {
  const rev = cr.revisions[cr.revisions.length - 1]
  const href = `${cr.base}cr/${cr.id}/`
  return (
    <tr
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('a')) location.href = href
      }}
    >
      <td className="home-c-cr">
        <a className="home-cr" href={href}>
          CR-{cr.id}
        </a>
      </td>
      <td className="home-num home-c-meta">
        <span className="home-repo" title={cr.repo}>
          {cr.repo}
        </span>
      </td>
      <td className="home-title">{cr.title}</td>
      <td className="home-c-status">
        <span className={`home-pill ${cr.review}`}>{LABEL[cr.review]}</span>
      </td>
      <td className="home-num home-c-meta">rev {rev.n}</td>
      <td className="home-num home-c-meta">
        {rev.files} file{rev.files === 1 ? '' : 's'} <span className="home-add">+{rev.additions}</span>{' '}
        <span className="home-del">-{rev.deletions}</span>
      </td>
      <td className={`home-num home-c-meta home-c-threads${openThreads ? '' : ' home-c-none'}`}>
        {openThreads ? <span className="home-threads-label">open threads </span> : null}
        {openThreads ?? ''}
      </td>
      <td className="home-num home-c-meta" title={fullTime(Date.parse(rev.createdAt))}>
        {ago(rev.createdAt)}
      </td>
    </tr>
  )
}

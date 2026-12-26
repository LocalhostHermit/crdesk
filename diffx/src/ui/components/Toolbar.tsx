import { useState } from 'react'
import { ArrowLeft, Check, ChevronDown, ChevronRight, Copy, Folder, GitBranch } from 'lucide-react'
import type { View } from '../hooks/useViews'
import type { Decision, Review } from '../hooks/useReview'
import { ReviewControls } from './ReviewControls'
import { ThemeToggle } from './ThemeToggle'
import { HelpButton } from '../tour/HelpButton'

interface ToolbarProps {
  repoName: string
  branch: string
  fileCount: number
  viewedCount: number
  additions: number
  deletions: number
  commentCount: number
  onCopyComments: () => Promise<void>
  views: View[] | null
  review: Review | null
  /** Owner comments and replies not yet sent to the agent */
  unsent: number
  onDecide: (decision: Decision) => void
  /** The page shows an older revision than the CR's latest */
  behind: boolean
  onHelp: () => void
}

export function Toolbar({
  repoName,
  branch,
  fileCount,
  viewedCount,
  additions,
  deletions,
  commentCount,
  onCopyComments,
  views,
  review,
  unsent,
  onDecide,
  behind,
  onHelp,
}: ToolbarProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')

  const handleCopy = async () => {
    try {
      await onCopyComments()
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
    setTimeout(() => setCopyState('idle'), 2000)
  }

  const shownBranch = review ? (review.branch ?? `CR-${review.cr}`) : branch
  const copyTitle =
    copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : `Copy ${commentCount} comment${commentCount === 1 ? '' : 's'}`

  const crLink = (id: string) => window.location.pathname.replace(/\/cr\/\d+\/.*$/, `/cr/${id}/`)

  return (
    <div className="toolbar">
      <div className="toolbar-left">
        {review && (
          <a className="btn btn-sm btn-ghost toolbar-back" href={review.home} title="All reviews">
            <ArrowLeft size={14} />
            <span className="toolbar-back-label">All reviews</span>
          </a>
        )}
        <span className="wordmark">
          cr<span>desk</span>
        </span>
        <span className="toolbar-sep" />
        <span className="toolbar-chips">
          <span className="toolbar-chip toolbar-repo" title={repoName}>
            <Folder size={13} />
            <span className="toolbar-title">{repoName}</span>
          </span>
          {shownBranch && (
            <span className="toolbar-chip toolbar-branch" title={review ? `CR-${review.cr} · ${review.title}` : undefined}>
              <GitBranch size={13} />
              <span className="mono">{shownBranch}</span>
            </span>
          )}
          {views && views.length > 1 && (
            <span className="toolbar-chip view-select-wrap">
              <select
                className="view-select"
                value={views.find((v) => v.current)?.href ?? ''}
                onChange={(e) => {
                  window.location.href = e.target.value
                }}
                title="Revision"
              >
                {views.map((v) => (
                  <option key={v.href} value={v.href}>
                    {review ? `CR-${review.cr} · ` : ''}
                    {v.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={12} className="view-select-arrow" />
            </span>
          )}
          <span className="toolbar-chip toolbar-stat">
            {fileCount} file{fileCount !== 1 ? 's' : ''}
            {additions > 0 && <span className="stat-additions">+{additions}</span>}
            {deletions > 0 && <span className="stat-deletions">−{deletions}</span>}
          </span>
        </span>
      </div>
      <div className="toolbar-right">
        {fileCount > 0 && (
          <span className="toolbar-viewed-count" title="Files you've marked Viewed">
            <b>{viewedCount}</b> / {fileCount} viewed
          </span>
        )}
        <button className="btn btn-sm btn-ghost btn-icon toolbar-copy" onClick={handleCopy} disabled={commentCount === 0} title={copyTitle}>
          {copyState === 'copied' ? <Check size={15} /> : <Copy size={15} />}
          {commentCount > 0 && <span className="btn-badge">{commentCount}</span>}
        </button>
        {review && <ReviewControls review={review} unsent={unsent} onDecide={onDecide} behind={behind} />}
        {review?.next && review.state === 'approved' && (
          <a className="btn btn-sm btn-ghost toolbar-next" href={crLink(review.next.id)} title={`Next CR: CR-${review.next.id} · ${review.next.title}`}>
            <span className="toolbar-next-label">Next CR</span>
            <ChevronRight size={14} />
          </a>
        )}
        <HelpButton onClick={onHelp} />
        <ThemeToggle />
      </div>
    </div>
  )
}

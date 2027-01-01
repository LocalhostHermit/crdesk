import { AppWindow, ArrowLeft, ChevronDown, ChevronRight, Folder, GitBranch } from 'lucide-react'
import type { View } from '../hooks/useViews'
import type { Review } from '../hooks/useReview'
import { ReviewControls, type ReviewControlsProps } from './ReviewControls'
import { ThemeToggle } from './ThemeToggle'
import { HelpButton } from '../tour/HelpButton'

interface ToolbarProps {
  repoName: string
  branch: string
  fileCount: number
  viewedCount: number
  /** Walkthrough steps marked Viewed, in the Guide view, shown instead of the files count; null elsewhere */
  steps: { viewed: number; total: number } | null
  additions: number
  deletions: number
  views: View[] | null
  review: Review | null
  /** Whether the preview panel is open; the Preview button toggles it */
  previewOpen?: boolean
  onTogglePreview?: () => void
  /** Passed on to the review controls */
  controls: Omit<ReviewControlsProps, 'review'>
  onHelp: () => void
}

export function Toolbar({
  repoName,
  branch,
  fileCount,
  viewedCount,
  steps,
  additions,
  deletions,
  views,
  review,
  previewOpen = false,
  onTogglePreview,
  controls,
  onHelp,
}: ToolbarProps) {
  const shownBranch = review ? (review.branch ?? `CR-${review.cr}`) : branch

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
        {review?.preview != null && onTogglePreview && (
          <button
            className={`btn btn-sm btn-ghost toolbar-preview${previewOpen ? ' btn-active' : ''}`}
            aria-pressed={previewOpen}
            onClick={onTogglePreview}
            title={`What this CR makes: the agent's server on port ${review.preview}, next to the diff`}
          >
            <AppWindow size={14} /> Preview
          </button>
        )}
      </div>
      <div className="toolbar-right">
        {steps && steps.total > 0 && (
          <span className="toolbar-viewed-count" title="Walkthrough steps you've marked Viewed">
            <b>{steps.viewed}</b> / {steps.total} steps
          </span>
        )}
        {!steps && fileCount > 0 && (
          <span className="toolbar-viewed-count" title="Files you've marked Viewed">
            <b>{viewedCount}</b> / {fileCount} viewed
          </span>
        )}
        {review && <ReviewControls review={review} {...controls} />}
        {review?.next && review.state === 'approved' && (
          <a className="btn btn-sm btn-ghost toolbar-next" href={crLink(review.next.id)} title={`Next CR: CR-${review.next.id} · ${review.next.title}`}>
            <span className="toolbar-next-label">Next CR</span>
            <ChevronRight size={14} />
          </a>
        )}
        <span className="toolbar-sep" />
        <HelpButton onClick={onHelp} />
        <ThemeToggle />
      </div>
    </div>
  )
}

import { useState } from 'react'
import { ArrowLeft, ChevronDown, GitBranch } from 'lucide-react'
import type { View } from '../hooks/useViews'
import type { Decision, Review } from '../hooks/useReview'
import { ReviewControls } from './ReviewControls'
import { ThemeToggle } from './ThemeToggle'

interface ToolbarProps {
  repoName: string
  branch: string
  fileCount: number
  additions: number
  deletions: number
  commentCount: number
  onCopyComments: () => Promise<void>
  views: View[] | null
  review: Review | null
  onDecide: (decision: Decision) => void
}

export function Toolbar({
  repoName,
  branch,
  fileCount,
  additions,
  deletions,
  commentCount,
  onCopyComments,
  views,
  review,
  onDecide,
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

  return (
    <div className="toolbar">
      <div className="toolbar-left">
        {review && (
          <a className="btn btn-sm toolbar-back" href={review.home}>
            <ArrowLeft size={14} />
            <span className="toolbar-back-label">All reviews</span>
          </a>
        )}
        <h1 className="toolbar-title">{repoName}</h1>
        {review ? (
          <span className="toolbar-branch toolbar-cr" title={`CR-${review.cr} · ${review.title}`}>
            <GitBranch size={12} />
            {review.branch ?? `CR-${review.cr}`}
          </span>
        ) : branch && (
          <span className="toolbar-branch">
            <GitBranch size={12} />
            {branch}
          </span>
        )}
        <span className="toolbar-stat">
          {fileCount} file{fileCount !== 1 ? 's' : ''} changed
          {additions > 0 && <span className="stat-additions"> +{additions}</span>}
          {deletions > 0 && <span className="stat-deletions"> -{deletions}</span>}
        </span>
      </div>
      <div className="toolbar-right">
        {views && views.length > 1 && (
          <span className="view-select-wrap">
            <select
              className="btn btn-sm view-select"
              value={views.find((v) => v.current)?.href ?? ''}
              onChange={(e) => { window.location.href = e.target.value }}
              title="Revision"
            >
              {views.map((v) => (
                <option key={v.href} value={v.href}>{v.label}</option>
              ))}
            </select>
            <ChevronDown size={12} className="view-select-arrow" />
          </span>
        )}
        <button
          className="btn btn-primary btn-sm toolbar-copy"
          onClick={handleCopy}
          disabled={commentCount === 0}
        >
          {copyState === 'copied' ? 'Copied!' : copyState === 'failed' ? 'Copy failed' : `Copy comments (${commentCount})`}
        </button>
        {review && <ReviewControls review={review} onDecide={onDecide} />}
        <ThemeToggle />
      </div>
    </div>
  )
}

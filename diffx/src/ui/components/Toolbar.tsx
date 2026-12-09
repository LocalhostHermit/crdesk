import { useState, useRef, useEffect } from 'react'
import { ArrowLeft, ChevronDown, GitBranch, Settings } from 'lucide-react'
import type { DiffOptions } from '../hooks/useDiff'
import type { View } from '../hooks/useViews'
import type { Decision, Review } from '../hooks/useReview'
import { ReviewControls } from './ReviewControls'

interface ToolbarProps {
  repoName: string
  branch: string
  fileCount: number
  additions: number
  deletions: number
  commentCount: number
  diffStyle: 'split' | 'unified'
  diffOptions: DiffOptions
  defaultTabSize: number
  softWrap: boolean
  browser?: string
  customMode: boolean
  onDiffStyleChange: (style: 'split' | 'unified') => void
  onDiffOptionsChange: (options: DiffOptions) => void
  onDefaultTabSizeChange: (size: number) => void
  onSoftWrapChange: (softWrap: boolean) => void
  onBrowserChange: (browser: string) => void
  onCopyComments: () => Promise<void>
  descriptionOpen: boolean | null
  onToggleDescription: () => void
  views: View[] | null
  review: Review | null
  onDecide: (decision: Decision) => void
  mode: 'guide' | 'diff' | null
  onModeChange: (mode: 'guide' | 'diff') => void
}

export function Toolbar({
  repoName,
  branch,
  fileCount,
  additions,
  deletions,
  commentCount,
  diffStyle,
  diffOptions,
  defaultTabSize,
  softWrap,
  browser,
  customMode,
  onDiffStyleChange,
  onDiffOptionsChange,
  onDefaultTabSizeChange,
  onSoftWrapChange,
  onBrowserChange,
  onCopyComments,
  descriptionOpen,
  onToggleDescription,
  views,
  review,
  onDecide,
  mode,
  onModeChange,
}: ToolbarProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsRef = useRef<HTMLDivElement>(null)

  const handleCopy = async () => {
    try {
      await onCopyComments()
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
    setTimeout(() => setCopyState('idle'), 2000)
  }

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false)
      }
    }
    if (settingsOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [settingsOpen])

  return (
    <div className="toolbar">
      <div className="toolbar-left">
        {review && (
          <a className="btn btn-sm toolbar-back" href={review.home}>
            <ArrowLeft size={14} />
            All reviews
          </a>
        )}
        <h1 className="toolbar-title">{repoName}</h1>
        {branch && (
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
        {mode !== null && (
          <div className="toolbar-toggle">
            <button className={`btn btn-sm ${mode === 'guide' ? 'btn-active' : ''}`} onClick={() => onModeChange('guide')}>
              Guide
            </button>
            <button className={`btn btn-sm ${mode === 'diff' ? 'btn-active' : ''}`} onClick={() => onModeChange('diff')}>
              Diff
            </button>
          </div>
        )}
        <div className="toolbar-toggle">
          <button
            className={`btn btn-sm ${diffStyle === 'split' ? 'btn-active' : ''}`}
            onClick={() => onDiffStyleChange('split')}
          >
            Split
          </button>
          <button
            className={`btn btn-sm ${diffStyle === 'unified' ? 'btn-active' : ''}`}
            onClick={() => onDiffStyleChange('unified')}
          >
            Unified
          </button>
        </div>
        <div className="settings-wrapper" ref={settingsRef}>
          <button
            className={`btn btn-sm settings-btn ${settingsOpen ? 'btn-active' : ''}`}
            onClick={() => setSettingsOpen(!settingsOpen)}
            title="Settings"
          >
            <Settings size={14} />
          </button>
          {settingsOpen && (
            <div className="settings-menu">
              {!customMode && (
                <>
                  <label className="settings-item">
                    <input
                      type="checkbox"
                      checked={diffOptions.staged}
                      onChange={(e) =>
                        onDiffOptionsChange({ ...diffOptions, staged: e.target.checked })
                      }
                    />
                    Show staged
                  </label>
                  <label className="settings-item">
                    <input
                      type="checkbox"
                      checked={diffOptions.untracked}
                      onChange={(e) =>
                        onDiffOptionsChange({ ...diffOptions, untracked: e.target.checked })
                      }
                    />
                    Show untracked
                  </label>
                </>
              )}
              <label className="settings-item">
                <input
                  type="checkbox"
                  checked={softWrap}
                  onChange={(e) => onSoftWrapChange(e.target.checked)}
                />
                Soft wrap
              </label>
              <div className="settings-item settings-item-spaced">
                <span>Default tab size</span>
                <select
                  className="settings-select"
                  value={defaultTabSize}
                  onChange={(e) => onDefaultTabSizeChange(Number(e.target.value))}
                >
                  <option value={2}>2</option>
                  <option value={4}>4</option>
                  <option value={8}>8</option>
                </select>
              </div>
              <div className="settings-item settings-item-spaced">
                <span>Browser</span>
                <select
                  className="settings-select"
                  value={browser || ''}
                  onChange={(e) => {
                    onBrowserChange(e.target.value)
                    setSettingsOpen(false)
                  }}
                >
                  <option value="">Default</option>
                  <option value="chrome">Chrome</option>
                  <option value="firefox">Firefox</option>
                  <option value="edge">Edge</option>
                  <option value="brave">Brave</option>
                </select>
              </div>
            </div>
          )}
        </div>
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
        {descriptionOpen !== null && (
          <button
            className={`btn btn-sm ${descriptionOpen ? 'btn-primary' : 'btn-secondary'}`}
            onClick={onToggleDescription}
          >
            Description
          </button>
        )}
        <button
          className="btn btn-primary btn-sm"
          onClick={handleCopy}
          disabled={commentCount === 0}
        >
          {copyState === 'copied' ? 'Copied!' : copyState === 'failed' ? 'Copy failed' : `Copy comments (${commentCount})`}
        </button>
        {review && <ReviewControls review={review} onDecide={onDecide} />}
      </div>
    </div>
  )
}

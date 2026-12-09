import { useState, useRef, useEffect } from 'react'
import { ChevronsUp, FileText, Settings, SlidersHorizontal } from 'lucide-react'
import type { DiffOptions } from '../hooks/useDiff'
import '../styles/view-controls.css'

interface ViewControlsProps {
  mode: 'guide' | 'diff' | null
  onModeChange: (mode: 'guide' | 'diff') => void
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
  descriptionOpen: boolean | null
  onToggleDescription: () => void
}

/** Guide / Diff, Split / Unified, Settings and Description, stacked in a box floating at the top right of the main area. */
export function ViewControls({
  mode,
  onModeChange,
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
  descriptionOpen,
  onToggleDescription,
}: ViewControlsProps) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('view-controls-collapsed') === 'true')
  const collapse = (value: boolean) => {
    localStorage.setItem('view-controls-collapsed', String(value))
    setCollapsed(value)
    setSettingsOpen(false)
  }
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsRef = useRef<HTMLDivElement>(null)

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

  if (collapsed) {
    return (
      <button className="view-controls-open" onClick={() => collapse(false)} title="Show view controls">
        <SlidersHorizontal size={14} />
      </button>
    )
  }

  return (
    <div className="view-controls">
      {mode !== null && (
        <div className="vc-seg">
          <button className={mode === 'guide' ? 'on' : ''} onClick={() => onModeChange('guide')}>Guide</button>
          <button className={mode === 'diff' ? 'on' : ''} onClick={() => onModeChange('diff')}>Diff</button>
        </div>
      )}
      <div className="vc-seg">
        <button className={diffStyle === 'split' ? 'on' : ''} onClick={() => onDiffStyleChange('split')}>Split</button>
        <button className={diffStyle === 'unified' ? 'on' : ''} onClick={() => onDiffStyleChange('unified')}>Unified</button>
      </div>
      <div className="vc-settings" ref={settingsRef}>
        <button className={`vc-btn ${settingsOpen ? 'on' : ''}`} onClick={() => setSettingsOpen(!settingsOpen)}>
          <Settings size={13} />
          Settings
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
      {descriptionOpen !== null && (
        <button className={`vc-btn ${descriptionOpen ? 'on' : ''}`} onClick={onToggleDescription}>
          <FileText size={13} />
          Description
        </button>
      )}
      <button className="vc-hide" onClick={() => collapse(true)} title="Hide view controls">
        <ChevronsUp size={13} />
      </button>
    </div>
  )
}

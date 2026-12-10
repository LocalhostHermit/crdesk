import { useEffect, useRef, useState } from 'react'
import { Settings } from 'lucide-react'
import type { DiffOptions } from '../hooks/useDiff'
import { PanelButton } from './PanelButton'

export interface SettingsMenuProps {
  diffOptions: DiffOptions
  defaultTabSize: number
  softWrap: boolean
  hideResolved: boolean
  browser?: string
  customMode: boolean
  onDiffOptionsChange: (options: DiffOptions) => void
  onDefaultTabSizeChange: (size: number) => void
  onSoftWrapChange: (softWrap: boolean) => void
  onHideResolvedChange: (hideResolved: boolean) => void
  onBrowserChange: (browser: string) => void
}

/** The Settings button and its menu (moved from the toolbar); a click anywhere else closes it. */
export function SettingsMenu({
  diffOptions,
  defaultTabSize,
  softWrap,
  hideResolved,
  browser,
  customMode,
  onDiffOptionsChange,
  onDefaultTabSizeChange,
  onSoftWrapChange,
  onHideResolvedChange,
  onBrowserChange,
}: SettingsMenuProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    if (open) document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  return (
    <div className="vc-settings" ref={ref}>
      <PanelButton icon={<Settings size={15} />} label="Settings" on={open} onClick={() => setOpen(!open)} />
      {open && (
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
          <label className="settings-item">
            <input
              type="checkbox"
              checked={hideResolved}
              onChange={(e) => onHideResolvedChange(e.target.checked)}
            />
            Hide resolved comments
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
                setOpen(false)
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
  )
}

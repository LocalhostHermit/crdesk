import { useEffect, useRef, useState } from 'react'
import { Settings } from 'lucide-react'
import type { DiffOptions } from '../hooks/useDiff'
import { PanelButton } from './PanelButton'

export interface SettingsMenuProps {
  diffOptions: DiffOptions
  defaultTabSize: number
  softWrap: boolean
  hideResolved: boolean
  customMode: boolean
  onDiffOptionsChange: (options: DiffOptions) => void
  onDefaultTabSizeChange: (size: number) => void
  onSoftWrapChange: (softWrap: boolean) => void
  onHideResolvedChange: (hideResolved: boolean) => void
  /** The Guide's steps one at a time; null hides the option (the Diff view, or no walkthrough) */
  oneStep?: boolean | null
  onOneStepChange?: (oneStep: boolean) => void
}

/** The Settings button and its menu (moved from the toolbar); a click anywhere else closes it. */
export function SettingsMenu({
  diffOptions,
  defaultTabSize,
  softWrap,
  hideResolved,
  customMode,
  onDiffOptionsChange,
  onDefaultTabSizeChange,
  onSoftWrapChange,
  onHideResolvedChange,
  oneStep = null,
  onOneStepChange,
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
          {oneStep !== null && onOneStepChange && (
            <label className="settings-item">
              <input type="checkbox" checked={oneStep} onChange={(e) => onOneStepChange(e.target.checked)} />
              Walkthrough one step at a time
            </label>
          )}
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
        </div>
      )}
    </div>
  )
}

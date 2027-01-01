import { AppWindow, PanelRight } from 'lucide-react'
import type { DiffStyle } from '../../types'
import '../styles/view-controls.css'
import { PanelButton } from './PanelButton'
import { Segmented } from './Segmented'
import { SettingsMenu, type SettingsMenuProps } from './SettingsMenu'

interface ViewControlsProps extends SettingsMenuProps {
  mode: 'guide' | 'diff' | null
  onModeChange: (mode: 'guide' | 'diff') => void
  diffStyle: DiffStyle
  canSplit: boolean
  onDiffStyleChange: (style: 'split' | 'unified') => void
  descriptionOpen: boolean | null
  onToggleDescription: () => void
  /** The Preview button, when the CR has a preview: whether it's shown, and how to show or hide it */
  preview: { on: boolean; port: number; onToggle: () => void } | null
}

/** Guide / Diff and Split / Unified on the left, Settings and Description on the right: a bar along the top of the main area. */
export function ViewControls({
  mode,
  onModeChange,
  diffStyle,
  canSplit,
  onDiffStyleChange,
  descriptionOpen,
  onToggleDescription,
  preview,
  ...settings
}: ViewControlsProps) {
  return (
    <div className="view-bar">
      {mode !== null && (
        <Segmented options={[['guide', 'Guide'], ['diff', 'Diff']]} value={mode} onChange={onModeChange} />
      )}
      {canSplit && (
        <Segmented options={[['split', 'Split'], ['unified', 'Unified']]} value={diffStyle} onChange={onDiffStyleChange} />
      )}
      {preview && (
        <>
          {(mode !== null || canSplit) && <span className="vc-sep" />}
          <button
            className={preview.on ? 'vc-preview on' : 'vc-preview'}
            aria-pressed={preview.on}
            onClick={preview.onToggle}
            title={`What this CR makes: the agent's server on port ${preview.port}, in the side panel`}
          >
            <AppWindow size={14} /> Preview
          </button>
        </>
      )}
      <span className="view-bar-end">
        <SettingsMenu {...settings} />
        {descriptionOpen !== null && (
          <PanelButton icon={<PanelRight size={15} />} label="Description and chat" on={descriptionOpen} onClick={onToggleDescription} />
        )}
      </span>
    </div>
  )
}

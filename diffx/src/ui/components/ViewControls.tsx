import { PanelRight } from 'lucide-react'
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
      <span className="view-bar-end">
        <SettingsMenu {...settings} />
        {descriptionOpen !== null && (
          <PanelButton icon={<PanelRight size={15} />} label="Description and chat" on={descriptionOpen} onClick={onToggleDescription} />
        )}
      </span>
    </div>
  )
}

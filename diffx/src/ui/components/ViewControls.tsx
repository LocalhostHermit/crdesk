import { useState } from 'react'
import { ChevronsUp, FileText, SlidersHorizontal } from 'lucide-react'
import '../styles/view-controls.css'
import { useNarrow } from '../useNarrow'
import { PanelButton } from './PanelButton'
import { Segmented } from './Segmented'
import { SettingsMenu, type SettingsMenuProps } from './SettingsMenu'

interface ViewControlsProps extends SettingsMenuProps {
  mode: 'guide' | 'diff' | null
  onModeChange: (mode: 'guide' | 'diff') => void
  diffStyle: 'split' | 'unified'
  canSplit: boolean
  onDiffStyleChange: (style: 'split' | 'unified') => void
  descriptionOpen: boolean | null
  onToggleDescription: () => void
}

/** Guide / Diff, Split / Unified, Settings and Description, stacked in a box floating at the top right of the main area. */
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
  const narrow = useNarrow()
  // On a phone the box starts hidden (it sits over the content) and that isn't saved.
  const [collapsed, setCollapsed] = useState(() =>
    matchMedia('(max-width: 768px)').matches || localStorage.getItem('view-controls-collapsed') === 'true')
  const collapse = (value: boolean) => {
    if (!narrow) localStorage.setItem('view-controls-collapsed', String(value))
    setCollapsed(value)
  }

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
        <Segmented options={[['guide', 'Guide'], ['diff', 'Diff']]} value={mode} onChange={onModeChange} />
      )}
      {canSplit && (
        <Segmented options={[['split', 'Split'], ['unified', 'Unified']]} value={diffStyle} onChange={onDiffStyleChange} />
      )}
      <SettingsMenu {...settings} />
      {descriptionOpen !== null && (
        <PanelButton icon={<FileText size={13} />} label="Description" on={descriptionOpen} onClick={onToggleDescription} />
      )}
      <button className="vc-hide" onClick={() => collapse(true)} title="Hide view controls">
        <ChevronsUp size={13} />
      </button>
    </div>
  )
}

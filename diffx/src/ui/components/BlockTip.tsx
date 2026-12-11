import { Lightbulb, X } from 'lucide-react'
import { useSettings } from '../hooks/useSettings'

/** Under a one-line comment: how to comment on several lines. × hides it for good. */
export function BlockTip() {
  const { settings, loaded, updateSettings } = useSettings()
  if (!loaded || settings.blockTipHidden) return null
  return (
    <div className="block-tip">
      <button className="block-tip-close" title="Hide this tip" aria-label="Hide this tip" onClick={() => updateSettings({ blockTipHidden: true })}>
        <X size={13} />
      </button>
      <Lightbulb size={13} />
      <span>Several lines? Drag down the line numbers instead.</span>
    </div>
  )
}

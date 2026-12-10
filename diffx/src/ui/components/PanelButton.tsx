import type { ReactNode } from 'react'

/** An icon button in the view bar, highlighted while what it opens is open; its label shows on hover. */
export function PanelButton({ icon, label, on, onClick }: {
  icon: ReactNode
  label: string
  on: boolean
  onClick: () => void
}) {
  return (
    <button className={`vc-icon ${on ? 'on' : ''}`} onClick={onClick} title={label} aria-label={label} aria-pressed={on}>
      {icon}
    </button>
  )
}

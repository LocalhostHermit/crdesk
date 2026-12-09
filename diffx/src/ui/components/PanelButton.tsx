import type { ReactNode } from 'react'

/** A full-width button in the view controls box, highlighted while what it opens is open. */
export function PanelButton({ icon, label, on, onClick }: {
  icon: ReactNode
  label: string
  on: boolean
  onClick: () => void
}) {
  return (
    <button className={`vc-btn ${on ? 'on' : ''}`} onClick={onClick}>
      {icon}
      {label}
    </button>
  )
}

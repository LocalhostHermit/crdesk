import { CircleHelp } from 'lucide-react'

/** The ? button: runs the page's tour again. */
export function HelpButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="btn btn-sm btn-ghost btn-icon tour-help" onClick={onClick} title="Take the tour">
      <CircleHelp size={16} />
    </button>
  )
}

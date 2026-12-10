import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import '../styles/update-toast.css'

interface Update {
  current: string | null
  latest: string | null
  url: string | null
  newer: boolean
}

const DISMISSED_KEY = 'diffx-dismissed-release'
const HOUR = 60 * 60 * 1000

/** A toast when the hub reports a newer release on GitHub; closing it hides that release for good. */
export function UpdateToast() {
  const [update, setUpdate] = useState<Update | null>(null)
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED_KEY))

  useEffect(() => {
    const check = () =>
      fetch('/api/update')
        .then((res) => (res.ok ? res.json() : null))
        .then(setUpdate)
        .catch(() => {})
    check()
    const timer = setInterval(check, HOUR)
    return () => clearInterval(timer)
  }, [])

  if (!update?.newer || !update.latest || update.latest === dismissed) return null
  const close = () => {
    localStorage.setItem(DISMISSED_KEY, update.latest!)
    setDismissed(update.latest)
  }
  return (
    <div className="update-toast" role="status">
      <span>
        <strong>{update.latest}</strong> is available{update.current ? ` (you have v${update.current})` : ''}.
        {update.url && (
          <>
            {' '}
            <a href={update.url} target="_blank" rel="noreferrer">
              Release notes
            </a>
          </>
        )}
      </span>
      <button className="update-toast-close" onClick={close} title="Dismiss">
        <X size={14} />
      </button>
    </div>
  )
}

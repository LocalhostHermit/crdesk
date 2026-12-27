import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import '../styles/update-toast.css'

interface Update {
  current: string | null
  canUpdate: boolean
  latest: string | null
  url: string | null
  newer: boolean
  failed?: string
}

const DISMISSED_KEY = 'diffx-dismissed-release'
const HOUR = 60 * 60 * 1000
const GIVE_UP_AFTER = 5 * 60 * 1000

type Progress = { state: 'idle' } | { state: 'updating' } | { state: 'failed'; message: string }

function reloadWhenRestarted(before: string | null, onFail: (message: string) => void) {
  const start = Date.now()
  let wentDown = false
  const poll = async () => {
    try {
      const res = await fetch('/api/update', { cache: 'no-store' })
      if (!res.ok) wentDown = true
      else {
        const body: Update = await res.json()
        if (wentDown || body.current !== before) return location.reload()
        if (body.failed) return onFail(body.failed)
      }
    } catch {
      wentDown = true
    }
    if (Date.now() - start > GIVE_UP_AFTER) return onFail("the hub didn't restart; see update.log in its state folder")
    setTimeout(poll, 1000)
  }
  setTimeout(poll, 1000)
}

/** A toast when the hub reports a newer release on GitHub; closing it hides that release for good. */
export function UpdateToast() {
  const [update, setUpdate] = useState<Update | null>(null)
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED_KEY))
  const [progress, setProgress] = useState<Progress>({ state: 'idle' })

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
  const startUpdate = async () => {
    setProgress({ state: 'updating' })
    try {
      const res = await fetch('/api/update', { method: 'POST' })
      if (res.status !== 202) {
        const body = await res.json().catch(() => ({}))
        return setProgress({ state: 'failed', message: body.error ?? `the hub answered ${res.status}` })
      }
    } catch {
      return setProgress({ state: 'failed', message: "couldn't reach the hub" })
    }
    reloadWhenRestarted(update.current, (message) => setProgress({ state: 'failed', message }))
  }
  const latest = update.latest.replace(/^v/, '')
  if (progress.state === 'updating') {
    return (
      <div className="update-toast" role="status">
        <span className="update-toast-text">
          <strong>Updating to crdesk {latest}…</strong>
          <span className="update-toast-sub">This page reloads when the hub is back.</span>
        </span>
      </div>
    )
  }
  return (
    <div className="update-toast" role="status">
      <span className="update-toast-text">
        <strong>crdesk {latest} is available</strong>
        <span className="update-toast-sub">
          {update.current && `You have ${update.current.replace(/^v/, '')}. `}
          {update.url && (
            <a href={update.url} target="_blank" rel="noreferrer">
              Release notes
            </a>
          )}
        </span>
        {progress.state === 'failed' && <span className="update-toast-error">Update failed: {progress.message}.</span>}
      </span>
      {update.canUpdate && (
        <button className="btn btn-sm btn-primary" onClick={startUpdate}>
          {progress.state === 'failed' ? 'Retry' : 'Update'}
        </button>
      )}
      <button className="btn btn-sm btn-ghost btn-icon" onClick={close} title="Dismiss" aria-label="Dismiss">
        <X size={14} />
      </button>
    </div>
  )
}

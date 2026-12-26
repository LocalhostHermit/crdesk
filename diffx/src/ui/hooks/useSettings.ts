import { useState, useEffect, useCallback } from 'react'
import type { DiffStyle } from '../../types'

export interface Settings {
  staged: boolean
  untracked: boolean
  diffStyle: DiffStyle
  defaultTabSize: number
  softWrap: boolean
  hideResolved?: boolean
  /** Set once the first-time tour of that page was taken or skipped. */
  tourHomeSeen?: boolean
  tourCrSeen?: boolean
  /** The comment form's tip about commenting on several lines was closed. */
  blockTipHidden?: boolean
  browser?: string
}

const DEFAULTS: Settings = {
  staged: true,
  untracked: true,
  diffStyle: 'split',
  defaultTabSize: 4,
  softWrap: false,
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    fetch('api/settings')
      .then((res) => res.json())
      .then((data) => {
        setSettings(data)
        setLoaded(true)
      })
      .catch(() => setLoaded(true))
  }, [])

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      // Only what changed: the server merges it, so another copy of the settings can't undo it.
      fetch('api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      return next
    })
  }, [])

  return { settings, loaded, updateSettings }
}

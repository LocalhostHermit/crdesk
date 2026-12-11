import { useCallback, useState } from 'react'
import { useSettings } from '../hooks/useSettings'

type Seen = 'tourHomeSeen' | 'tourCrSeen'

/**
 * A page's first-time tour: offered once (the welcome card) until it's taken or skipped, which is
 * saved in the hub's settings so other devices don't offer it again. `replay` runs it any time.
 */
export function useTour(seen: Seen, ready: boolean) {
  const { settings, loaded, updateSettings } = useSettings()
  const [state, setState] = useState<'idle' | 'welcome' | 'steps' | 'done'>('idle')
  const offer = state === 'idle' && loaded && ready && !settings[seen]
  const markSeen = useCallback(() => {
    if (!settings[seen]) updateSettings({ [seen]: true })
  }, [settings, seen, updateSettings])
  return {
    welcome: offer || state === 'welcome',
    running: state === 'steps',
    start: () => {
      markSeen()
      setState('steps')
    },
    close: () => {
      markSeen()
      setState('done')
    },
    replay: () => setState('steps'),
  }
}

import { useSyncExternalStore } from 'react'

/** Phone-sized screens: the layout changes below this width. */
const QUERY = '(max-width: 768px)'

export function useNarrow(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = matchMedia(QUERY)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () => matchMedia(QUERY).matches,
  )
}

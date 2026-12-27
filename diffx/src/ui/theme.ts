import { useSyncExternalStore } from 'react'

/**
 * Light / dark / system, chosen by the owner and remembered (shared by every page of the hub).
 * The stylesheets keep their `prefers-color-scheme: dark` blocks; a fixed choice turns those
 * blocks on or off instead of following the system.
 */
export type Theme = 'system' | 'light' | 'dark'

/** The syntax colours of diffs, in light and dark mode */
export const DIFF_THEME = { dark: 'github-dark', light: 'github-light' } as const

const KEY = 'theme'
const listeners = new Set<() => void>()
const original = new WeakMap<MediaList, string>()

export function getTheme(): Theme {
  const saved = localStorage.getItem(KEY)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

function eachDarkRule(fn: (media: MediaList, text: string) => void) {
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSMediaRule)) continue
      const text = original.get(rule.media) ?? rule.media.mediaText
      if (!text.includes('prefers-color-scheme')) continue
      original.set(rule.media, text)
      fn(rule.media, text)
    }
  }
}

export function applyTheme(theme: Theme = getTheme()) {
  eachDarkRule((media, text) => {
    const dark = text.includes('dark')
    media.mediaText = theme === 'system' ? text : (theme === 'dark') === dark ? 'all' : 'not all'
  })
  document.documentElement.style.colorScheme = theme === 'system' ? 'light dark' : theme
}

export function setTheme(theme: Theme) {
  localStorage.setItem(KEY, theme)
  const change = () => {
    applyTheme(theme)
    for (const l of listeners) l()
  }
  // a short crossfade instead of a jump in brightness; instant with reduced motion
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(change)
  else change()
}

const NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' }
export const nextTheme = (theme: Theme): Theme => NEXT[theme]

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getTheme,
  )
}

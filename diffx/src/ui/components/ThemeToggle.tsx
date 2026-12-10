import { Monitor, Moon, Sun } from 'lucide-react'
import { nextTheme, setTheme, useTheme } from '../theme'

const ICON = { system: Monitor, light: Sun, dark: Moon }
const LABEL = { system: 'Theme: system', light: 'Theme: light', dark: 'Theme: dark' }

/** One button that cycles system -> light -> dark. */
export function ThemeToggle() {
  const theme = useTheme()
  const Icon = ICON[theme]
  return (
    <button className="btn btn-sm btn-ghost btn-icon theme-toggle" onClick={() => setTheme(nextTheme(theme))} title={`${LABEL[theme]} (click to change)`}>
      <Icon size={14} />
    </button>
  )
}

import { useEffect, useState } from 'react';

type Theme = 'system' | 'light' | 'dark';

export function ThemePicker() {
  // The built page shows "system"; the choice the <head> script applied is read once React runs.
  const [theme, setTheme] = useState<Theme>('system');
  useEffect(() => setTheme((document.documentElement.dataset.theme as Theme | undefined) ?? 'system'), []);
  const pick = (t: Theme) => {
    if (t === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
    try {
      if (t === 'system') localStorage.removeItem('theme');
      else localStorage.setItem('theme', t);
    } catch {}
    setTheme(t);
  };
  const button = (t: Theme, label: string, icon: React.ReactNode) => (
    <button data-theme={t} title={label} aria-label={label} aria-pressed={theme === t} onClick={() => pick(t)}>
      <svg viewBox="0 0 24 24">{icon}</svg>
    </button>
  );
  return (
    <div className="theme" role="group" aria-label="Theme">
      {button('system', 'Match the system', <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>)}
      {button('light', 'Light', <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>)}
      {button('dark', 'Dark', <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />)}
    </div>
  );
}

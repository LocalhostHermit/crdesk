import { useEffect, useState } from 'react';
import dark from '../assets/icons/dark.svg';
import light from '../assets/icons/light.svg';
import system from '../assets/icons/system.svg';

/** An icon from assets/icons, drawn in the text colour through a CSS mask. */
export function Icon({ src }: { src: string }) {
  return <span className="icon" aria-hidden="true" style={{ maskImage: `url("${src}")` }} />;
}

type Theme = 'system' | 'light' | 'dark';

export function ThemePicker() {
  // The built page shows "system"; the choice the <head> script applied is read once React runs.
  const [theme, setTheme] = useState<Theme>('system');
  useEffect(() => setTheme((document.documentElement.dataset.theme as Theme | undefined) ?? 'system'), []);
  const pick = (t: Theme) => {
    const change = () => {
      if (t === 'system') delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = t;
    };
    // A short crossfade instead of a jump in brightness; instant with reduced motion.
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(change);
    else change();
    try {
      if (t === 'system') localStorage.removeItem('theme');
      else localStorage.setItem('theme', t);
    } catch {}
    setTheme(t);
  };
  const icons: Record<Theme, string> = { system, light, dark };
  const labels: Record<Theme, string> = { system: 'Match the system', light: 'Light', dark: 'Dark' };
  const order: Theme[] = ['system', 'light', 'dark'];
  const next = order[(order.indexOf(theme) + 1) % order.length];
  return (
    <>
      {/* Wide screens: three buttons. Phones: one button that steps through them. */}
      <div className="theme" role="group" aria-label="Theme">
        {order.map((t) => (
          <button key={t} data-theme={t} title={labels[t]} aria-label={labels[t]} aria-pressed={theme === t} onClick={() => pick(t)}>
            <Icon src={icons[t]} />
          </button>
        ))}
      </div>
      <button className="theme-toggle" title={`Theme: ${labels[theme]}`} aria-label={`Theme: ${labels[theme]}. Switch to ${labels[next]}`} onClick={() => pick(next)}>
        <Icon src={icons[theme]} />
      </button>
    </>
  );
}

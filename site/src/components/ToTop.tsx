import { useEffect, useState } from 'react';
import up from '../assets/icons/arrow-up.svg';
import { Icon } from './ThemePicker';

/** A button in the bottom right corner that scrolls back to the top, shown once the page is scrolled down a screen. */
export function ToTop() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const check = () => setShown(window.scrollY > window.innerHeight);
    check();
    window.addEventListener('scroll', check, { passive: true });
    return () => window.removeEventListener('scroll', check);
  }, []);
  const toTop = () => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  };
  return (
    <button className="to-top" data-shown={shown} aria-label="Back to top" title="Back to top" tabIndex={shown ? 0 : -1} onClick={toTop}>
      <Icon src={up} />
    </button>
  );
}

import type { ReactNode } from 'react';
import { AUTHOR, REPO } from '../links';
import { ThemePicker } from './ThemePicker';

const BASE = import.meta.env.BASE_URL;

/** The header, main area and footer every page shares. */
export function Layout({ main, children }: { main?: string; children: ReactNode }) {
  return (
    <div className="wrap">
      <header className="top">
        <a className="mark" href={BASE}><img src={`${BASE}favicon.svg`} alt="" /><span>cr<b>desk</b></span></a>
        <nav>
          <a className="wide" href={`${BASE}releases.html`}>Releases</a>
          <a className="star" href={REPO}>
            <span className="gh-mark" aria-hidden="true" />
            <span>Star<span className="wide"> on GitHub</span></span>
          </a>
          <ThemePicker />
        </nav>
      </header>

      <main className={main}>{children}</main>

      <footer>
        <span>Created by <a href={AUTHOR}>Shree Venkatesh</a></span>
        <nav>
          <a href={REPO}>GitHub</a>
          <span className="dot" aria-hidden="true">·</span>
          <a href={`${BASE}releases.html`}>Releases</a>
          <span className="dot" aria-hidden="true">·</span>
          <a href={`${BASE}terms.html`}>Terms</a>
          <span className="dot" aria-hidden="true">·</span>
          <a href={`${BASE}privacy.html`}>Privacy</a>
        </nav>
      </footer>
    </div>
  );
}

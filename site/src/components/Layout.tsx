import type { ReactNode } from 'react';
import { AUTHOR, REPO } from '../links';
import { ThemePicker } from './ThemePicker';
import { ToTop } from './ToTop';

const BASE = import.meta.env.BASE_URL;

/** The header, main area and footer every page shares. */
export function Layout({ main, children }: { main?: string; children: ReactNode }) {
  return (
    <div className="wrap">
      <header className="top">
        <a className="mark" href={BASE}><img src={`${BASE}favicon.svg`} alt="" /><span>cr<b>desk</b></span></a>
        <nav>
          <a href={`${BASE}releases.html`}>Releases</a>
          <a className="star" href={REPO} title="Star crdesk on GitHub">
            <span className="gh-mark" aria-hidden="true" />
            <span className="star-text">Star<span className="wide"> on GitHub</span></span>
          </a>
          <ThemePicker />
        </nav>
      </header>

      <main className={main}>{children}</main>

      <footer>
        <span>Created by <a href={AUTHOR}>Localhost Hermit</a></span>
        <nav>
          <a href={REPO}>GitHub</a>
          <span className="dot" aria-hidden="true">·</span>
          <a href={`${BASE}releases.html`}>Releases</a>
          <span className="dot" aria-hidden="true">·</span>
          <a href={`${BASE}terms.html`}>Terms</a>
          <span className="dot" aria-hidden="true">·</span>
          <a href={`${BASE}privacy.html`}>Privacy</a>
          <span className="dot" aria-hidden="true">·</span>
          <a href={`${BASE}contact.html`}>Contact</a>
        </nav>
      </footer>
      <ToTop />
    </div>
  );
}

import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { PAGES, type PageName } from './pages';

/** A page's HTML, written into its .html file when the site is built. */
export function render(page: string) {
  const Page = PAGES[page as PageName] ?? PAGES.home;
  return renderToString(<StrictMode><Page /></StrictMode>);
}

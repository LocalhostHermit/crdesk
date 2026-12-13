import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { PAGES, type PageName } from './pages';
import './styles.css';

const root = document.getElementById('root')!;
const Page = PAGES[root.dataset.page as PageName] ?? PAGES.home;
const app = <StrictMode><Page /></StrictMode>;
// A built page arrives already rendered (see render.tsx), so React takes over that HTML; the dev
// server sends an empty root.
if (root.hasChildNodes()) hydrateRoot(root, app);
else createRoot(root).render(app);

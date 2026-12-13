import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Home } from './pages/Home';
import { NotFound } from './pages/NotFound';
import { Privacy } from './pages/Privacy';
import { Releases } from './pages/Releases';
import { Terms } from './pages/Terms';
import './styles.css';

// Each HTML page names its page in <div id="root" data-page="...">.
const PAGES = { home: Home, releases: Releases, terms: Terms, privacy: Privacy, notfound: NotFound };

const root = document.getElementById('root')!;
const Page = PAGES[root.dataset.page as keyof typeof PAGES] ?? Home;
createRoot(root).render(<StrictMode><Page /></StrictMode>);

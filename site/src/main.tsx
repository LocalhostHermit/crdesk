import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Home } from './pages/Home';
import './styles.css';

// Each HTML page names its page in <div id="root" data-page="...">.
const PAGES = { home: Home };

const root = document.getElementById('root')!;
const Page = PAGES[root.dataset.page as keyof typeof PAGES] ?? Home;
createRoot(root).render(<StrictMode><Page /></StrictMode>);

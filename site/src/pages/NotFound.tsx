import { useEffect, useState } from 'react';
import { Layout } from '../components/Layout';

const BASE = import.meta.env.BASE_URL;

/** GitHub Pages shows this for any address the site doesn't have. */
export function NotFound() {
  // The address asked for, and the home page's, are filled in once the page runs in the browser.
  const [paths, setPaths] = useState({ asked: '', home: '' });
  useEffect(() => setPaths({ asked: location.pathname, home: new URL(BASE, location.href).pathname }), []);
  return (
    <Layout main="notfound">
      <p className="code">404</p>
      <h1>Page not found</h1>
      <p className="sub">Nothing lives at this address. The link may be old, or the address mistyped.</p>
      <div className="minidiff" aria-label="Suggested change">
        <div className="del"><span>-</span><code>{paths.asked}</code></div>
        <div className="add"><span>+</span><code>{paths.home}</code></div>
      </div>
      <p className="go"><a className="tour" href={BASE}>Go to the home page</a></p>
    </Layout>
  );
}

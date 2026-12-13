import { Layout } from '../components/Layout';

const BASE = import.meta.env.BASE_URL;

/** GitHub Pages shows this for any address the site doesn't have. */
export function NotFound() {
  return (
    <Layout main="notfound">
      <p className="code">404</p>
      <h1>Page not found</h1>
      <p className="sub">Nothing lives at this address. The link may be old, or the address mistyped.</p>
      <div className="minidiff" aria-label="Suggested change">
        <div className="del"><span>-</span><code>{location.pathname}</code></div>
        <div className="add"><span>+</span><code>{new URL(BASE, location.href).pathname}</code></div>
      </div>
      <p className="go"><a className="tour" href={BASE}>Go to the home page</a></p>
    </Layout>
  );
}

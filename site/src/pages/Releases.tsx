import releases from 'virtual:releases';
import { Layout } from '../components/Layout';
import { REPO } from '../links';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "11 Dec 2026", the same in every locale.
function day(iso: string) {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

// x.y.0 releases get a larger heading and dot than patch releases.
const MAJOR = /^v?\d+\.\d+\.0$/;

export function Releases() {
  return (
    <Layout main="releases">
      <h1>Releases</h1>
      <p className="gh"><a href={`${REPO}/releases`}>View releases on GitHub</a></p>
      {releases.length === 0 ? (
        <p className="empty">The release history couldn't be loaded. <a href={`${REPO}/releases`}>See it on GitHub</a>.</p>
      ) : (
        <ol className="timeline">
          {releases.map((r, i) => (
            <li key={r.tag} className={[MAJOR.test(r.tag) ? 'major' : 'patch', i === 0 && 'latest'].filter(Boolean).join(' ')}>
              <header>
                <h2><a href={r.url}>{r.name || r.tag}</a></h2>
                <time dateTime={r.date}>{day(r.date)}</time>
                {i === 0 && <span className="tag">Latest</span>}
              </header>
              <div className="notes" dangerouslySetInnerHTML={{ __html: r.html }} />
            </li>
          ))}
        </ol>
      )}
    </Layout>
  );
}

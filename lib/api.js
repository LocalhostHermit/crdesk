/*
 * CR API, used by the agent. Takes a web Request, returns a Response, or null if the path
 * isn't one of these. The repo-level calls are under /api/, everything about one CR is under
 * that CR's /cr/NNN/api/ (lib/hub.js serves the rest of it).
 *
 *   GET  /api/crs                            all CRs
 *   POST /api/crs                            { title, description, base, head, id? } -> 201 new CR
 *   GET  /cr/NNN/api/cr                      one CR
 *   POST /cr/NNN/api/revisions               { head, base?, note?, description? } -> 201 updated CR
 *   GET  /cr/NNN/api/revisions/:n/patch      the saved diff of revision n
 *
 * CRs come back with `review`: pending | approved | stale | changes. Decisions are made on each
 * CR's page (lib/hub.js, api/review).
 */
import { StoreError, reviewState } from './store.js';

const MAX_BODY = 256 * 1024;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function text(body, type) {
  return new Response(body, { headers: { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' } });
}

export async function readJson(request) {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) {
    throw new StoreError(415, 'send JSON with content-type: application/json');
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY) throw new StoreError(413, 'request body too large');
  try {
    const body = JSON.parse(raw);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new StoreError(400, 'body must be a JSON object');
  }
}

const withReview = (cr) => ({ ...cr, review: reviewState(cr) });

/** True when the request comes from a page served by this hub (the browser sets Origin). */
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch {
    return false;
  }
}

export function createApi(store) {
  const routes = [
    ['GET', /^\/api\/crs$/, async () => json(200, (await store.list()).map(withReview))],
    ['POST', /^\/api\/crs$/, async (req) => json(201, withReview(await store.create(await readJson(req))))],
    ['GET', /^\/cr\/(\d{3,})\/api\/cr$/, async (req, [id]) => json(200, withReview(await store.get(id)))],
    ['POST', /^\/cr\/(\d{3,})\/api\/revisions$/, async (req, [id]) => json(201, withReview(await store.addRevision(id, await readJson(req))))],
    ['GET', /^\/cr\/(\d{3,})\/api\/revisions\/(\d+)\/patch$/, async (req, [id, n]) => text(await store.patch(id, Number(n)), 'text/plain')],
  ];
  const isApi = (pathname) => pathname.startsWith('/api/crs') || /^\/cr\/\d{3,}\/api\/(cr|revisions)(\/|$)/.test(pathname);

  return async function handle(request) {
    const { pathname } = new URL(request.url);
    if (!isApi(pathname)) return null;
    const matching = routes.filter(([, re]) => re.test(pathname));
    if (matching.length === 0) return json(404, { error: 'not found' });
    const route = matching.find(([method]) => method === request.method);
    if (!route) return json(405, { error: `use ${matching.map(([m]) => m).join(' or ')}` });
    try {
      return await route[2](request, pathname.match(route[1]).slice(1));
    } catch (err) {
      if (err instanceof StoreError) return json(err.status, { error: err.message });
      console.error(err);
      return json(500, { error: 'internal error' });
    }
  };
}

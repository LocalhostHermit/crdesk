/*
 * CR API, used by the agent. Takes a web Request, returns a Response (or null if the path
 * isn't an API path), so the hub server (next CR) can mount it next to the diffx apps.
 *
 *   GET  /api/crs                          all CRs
 *   POST /api/crs                          { title, description, base, head } -> 201 new CR
 *   GET  /api/crs/:id                      one CR
 *   GET  /api/crs/:id/description          its description (markdown)
 *   POST /api/crs/:id/revisions            { head, base?, note?, description? } -> 201 updated CR
 *   GET  /api/crs/:id/revisions/:n/patch   the saved diff of revision n
 *
 * Authentication and Origin checks come with the security CR; until then the hub only
 * listens on 127.0.0.1.
 */
import { StoreError } from './store.js';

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

async function readJson(request) {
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

export function createApi(store) {
  const routes = [
    ['GET', /^\/api\/crs$/, async () => json(200, await store.list())],
    ['POST', /^\/api\/crs$/, async (req) => json(201, await store.create(await readJson(req)))],
    ['GET', /^\/api\/crs\/(\d+)$/, async (req, [id]) => json(200, await store.get(id))],
    ['GET', /^\/api\/crs\/(\d+)\/description$/, async (req, [id]) => text(await store.description(id), 'text/markdown')],
    ['POST', /^\/api\/crs\/(\d+)\/revisions$/, async (req, [id]) => json(201, await store.addRevision(id, await readJson(req)))],
    ['GET', /^\/api\/crs\/(\d+)\/revisions\/(\d+)\/patch$/, async (req, [id, n]) => text(await store.patch(id, Number(n)), 'text/plain')],
  ];

  return async function handle(request) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/crs')) return null;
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

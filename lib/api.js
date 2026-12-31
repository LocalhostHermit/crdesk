/*
 * CR API, used by the agent. Takes a web Request, returns a Response, or null if the path
 * isn't an API path.
 *
 *   GET  /api/crs                          all CRs; open ones also have openThreads (the
 *                                          number of comment threads not resolved) and position
 *                                          (their place in review order, lib/order.js; others null)
 *   POST /api/crs                          { title, description, base, head, id?, guide? } -> 201 new CR
 *   GET  /api/crs/:id                      one CR
 *   GET  /api/crs/:id/description          its description (markdown)
 *   POST /api/crs/:id/revisions            { head, base?, note?, description?, guide? } -> 201 updated CR
 *                                          (restacked: true when the latest revision moved instead)
 *   GET  /api/crs/:id/revisions/:n/patch   the saved diff of revision n
 *   GET  /api/crs/:id/guide                the walkthrough (markdown), 404 if none
 *   PUT  /api/crs/:id/guide                { guide } replaces it without a new revision
 *   POST /api/crs/:id/shipped              the agent pushed it: status becomes shipped (409 unless
 *                                          approved at its latest revision)
 *   POST /api/crs/:id/cancel               it won't ship: status becomes cancelled (owner or agent;
 *                                          409 if shipped)
 *   POST /api/crs/:id/reopen               a cancelled CR is open again, in the review state it had
 *   PUT  /api/crs/:id/preview              { port } of the server the agent runs for the CR (on
 *                                          127.0.0.1); { port: null } removes it. The CR page
 *                                          links to it through the hub's preview port.
 *   GET  /api/crs/:id/guide/check          served by lib/hub.js: the walkthrough's coverage
 *   GET  /api/crs/:id/decisions            served by lib/hub.js: a stream of approve / request changes
 *
 * CRs come back with `review`: pending | approved | stale | changes, and `status`: open | shipped |
 * cancelled.
 * Decisions are made on each CR's page (lib/hub.js, api/review).
 */
import { StoreError, reviewState } from './store.js';
import { reviewOrder } from './order.js';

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

/** `openThreads(id)` counts a CR's unresolved threads, for the list (lib/hub.js has the comments). */
export function createApi(store, { openThreads = null } = {}) {
  const listed = async (cr) => (openThreads && cr.status === 'open'
    ? { ...withReview(cr), openThreads: await openThreads(cr.id) }
    : withReview(cr));
  const routes = [
    ['GET', /^\/api\/crs$/, async () => {
      const all = await store.list();
      const position = new Map(reviewOrder(all.filter((cr) => cr.status === 'open')).map((cr, i) => [cr.id, i]));
      return json(200, await Promise.all(all.map(async (cr) => ({ ...(await listed(cr)), position: position.get(cr.id) ?? null }))));
    }],
    ['POST', /^\/api\/crs$/, async (req) => json(201, withReview(await store.create(await readJson(req))))],
    ['GET', /^\/api\/crs\/(\d+)$/, async (req, [id]) => json(200, withReview(await store.get(id)))],
    ['GET', /^\/api\/crs\/(\d+)\/description$/, async (req, [id]) => text(await store.description(id), 'text/markdown')],
    ['POST', /^\/api\/crs\/(\d+)\/revisions$/, async (req, [id]) => json(201, withReview(await store.addRevision(id, await readJson(req))))],
    ['GET', /^\/api\/crs\/(\d+)\/guide$/, async (req, [id]) => {
      const guide = await store.guide(id);
      return guide === null ? json(404, { error: `CR ${id} has no walkthrough` }) : text(guide, 'text/markdown');
    }],
    ['PUT', /^\/api\/crs\/(\d+)\/guide$/, async (req, [id]) => json(200, withReview(await store.setGuide(id, await readJson(req))))],
    ['POST', /^\/api\/crs\/(\d+)\/shipped$/, async (req, [id]) => json(200, withReview(await store.ship(id)))],
    ['POST', /^\/api\/crs\/(\d+)\/cancel$/, async (req, [id]) => json(200, withReview(await store.cancel(id)))],
    ['POST', /^\/api\/crs\/(\d+)\/reopen$/, async (req, [id]) => json(200, withReview(await store.reopen(id)))],
    ['PUT', /^\/api\/crs\/(\d+)\/preview$/, async (req, [id]) => json(200, withReview(await store.setPreview(id, await readJson(req))))],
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

/*
 * The hub: one request handler for a repo's whole review site.
 *
 *   /api/crs...                CR API (lib/api.js)
 *   /cr/NNN/...                diffx for CR NNN's latest revision (base..head), with comments
 *                              saved in crs/NNN/comments.json
 *   /cr/NNN/since/M/...        what changed from revision M to the latest (head M..latest head),
 *                              same comments: its new side is the latest code
 *   /cr/NNN/rev/M/...          revision M's full diff, read-only: no comments shown, comment
 *                              writes refused (their line numbers belong to the latest revision)
 *   <any of these>/api/description   the CR's description, plus a revisions table
 *   <any of these>/api/views         the views above, for the page's revision picker
 *   <any of these>/api/review        GET the review state; POST { decision, revision } records the
 *                                    owner's decision (same-origin only, not on older revisions)
 *   /cr/NNN, .../rev/M         redirect to the same path with a trailing slash
 *   /                          the home page (diffx/home.html): every CR with its review state
 *   /assets/...                built client files from diffx/dist/client, for the home page
 *   /api/info                  { repo }: the repo's folder name
 *   /api/events?after=N        events after cursor N (lib/events.js): { cursor, events }.
 *                              Optional: wait=S (up to 60 s) waits for one if there are none yet,
 *                              cr=NNN and by=user|agent filter. Without `after`: the latest cursor,
 *                              no events.
 *   /favicon.ico               204, browsers ask for it on their own
 *
 * diffx runs git in the current directory, so createHub changes into the repo: one repo
 * per process.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openStore, StoreError, reviewState } from './store.js';
import { createApi, readJson, sameOrigin } from './api.js';
import { FileCommentStore } from './comments.js';
import { openEvents } from './events.js';
import { DATA_DIR } from './name.js';

const DIFFX_DIST = fileURLToPath(new URL('../diffx/dist/', import.meta.url));
const ASSET_PATH = /^\/assets\/[\w.-]+$/;
const ASSET_TYPES = {
  '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.png': 'image/png',
};
const MAX_WAIT_S = 60;
const CR_PATH = /^\/cr\/(\d{3,})(?:\/(rev|since)\/(\d+))?(\/.*)?$/;

const NO_COMMENTS = {
  getAll: async () => [],
  add: async () => null,
  update: async () => null,
  remove: async () => false,
  addReply: async () => null,
};

function notFound(message = 'not found') {
  return new Response(message, { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

function noStore(body, type) {
  return new Response(body, { headers: { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' } });
}

/** Which diff a URL shows: null if the revision doesn't exist or is the latest. */
function resolveView(cr, kind, n) {
  const latest = cr.revisions.at(-1);
  if (!kind) return { key: `latest:${latest.n}`, range: `${latest.base}..${latest.head}`, comments: true };
  const rev = cr.revisions.find((r) => r.n === n);
  if (!rev || rev === latest) return null;
  if (kind === 'rev') return { key: `rev:${n}`, range: `${rev.base}..${rev.head}`, comments: false };
  return { key: `since:${n}:${latest.n}`, range: `${rev.head}..${latest.head}`, comments: true };
}

function views(cr, currentKey) {
  const latest = cr.revisions.at(-1);
  const older = cr.revisions.slice(0, -1).reverse();
  const root = `/cr/${cr.id}/`;
  const list = [{ key: `latest:${latest.n}`, label: `Revision ${latest.n} (latest)`, href: root, comments: true }];
  for (const r of older) {
    const moved = r.base !== latest.base ? ', base moved' : '';
    list.push({ key: `since:${r.n}:${latest.n}`, label: `Changes since revision ${r.n}${moved}`, href: `${root}since/${r.n}/`, comments: true });
  }
  for (const r of older) list.push({ key: `rev:${r.n}`, label: `Revision ${r.n}`, href: `${root}rev/${r.n}/`, comments: false });
  return list.map(({ key, label, href, comments }) => ({ label, href, comments, current: key === currentKey }));
}

function review(cr, view) {
  return {
    state: reviewState(cr),
    latest: cr.revisions.at(-1).n,
    decision: cr.decision ?? null,
    canDecide: view.comments,
    home: '/',
  };
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

async function decide(store, cr, view, request) {
  if (!sameOrigin(request)) return json(403, { error: 'decisions are made on the review page' });
  if (!view.comments) return json(403, { error: 'decide on the latest revision' });
  try {
    return json(200, review(await store.decide(cr.id, await readJson(request)), view));
  } catch (err) {
    if (err instanceof StoreError) return json(err.status, { error: err.message });
    throw err;
  }
}

async function eventsResponse(events, params) {
  const filter = {};
  const cr = params.get('cr');
  if (cr !== null) {
    if (!/^\d{3,}$/.test(cr)) return json(400, { error: 'cr must be 3 or more digits, like "012"' });
    filter.cr = cr;
  }
  const by = params.get('by');
  if (by !== null) {
    if (!['user', 'agent'].includes(by)) return json(400, { error: 'by must be "user" or "agent"' });
    filter.by = by;
  }
  const after = params.get('after');
  if (after === null) return json(200, { cursor: events.cursor(), events: [] });
  if (!/^\d+$/.test(after)) return json(400, { error: 'after must be a cursor (0 or more)' });
  const wait = params.get('wait') ?? '0';
  if (!/^\d+$/.test(wait) || Number(wait) > MAX_WAIT_S) {
    return json(400, { error: `wait must be 0 to ${MAX_WAIT_S} seconds` });
  }
  return json(200, await events.after(Number(after), filter, Number(wait) * 1000));
}

function withRevisions(description, cr) {
  if (cr.revisions.length < 2) return description;
  const rows = cr.revisions.map((r) => {
    const note = (r.note ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
    return `| ${r.n} | \`${r.head.slice(0, 7)}\` | ${r.createdAt.slice(0, 16).replace('T', ' ')} UTC | ${note} |`;
  });
  return `${description.trimEnd()}\n\n## Revisions\n\n| # | Commit | Added | Note |\n|---|---|---|---|\n${rows.join('\n')}\n`;
}

export async function createHub({ repo, onEvent }) {
  const serverFile = path.join(DIFFX_DIST, 'server.mjs');
  const clientDir = path.join(DIFFX_DIST, 'client');
  if (!fs.existsSync(serverFile) || !['index.html', 'home.html'].every((f) => fs.existsSync(path.join(clientDir, f)))) {
    throw new Error('diffx is not built: run npm run build:diffx');
  }
  const { createApp } = await import(pathToFileURL(serverFile).href);

  process.chdir(repo);
  const events = openEvents(path.join(repo, DATA_DIR, 'events.jsonl'));
  if (onEvent) events.onEvent(onEvent);
  const store = openStore(repo, (e) => events.emit(e));
  const api = createApi(store);
  const comments = new Map(); // id -> FileCommentStore, one per CR for the life of the process
  const apps = new Map(); // `${id}:${view key}` -> diffx app

  function appFor(id, view) {
    const key = `${id}:${view.key}`;
    if (!apps.has(key)) {
      if (!comments.has(id)) {
        const file = path.join(store.root, id, 'comments.json');
        comments.set(id, new FileCommentStore(file, (e) => events.emit({ cr: id, ...e })));
      }
      apps.set(key, createApp(clientDir, [view.range], view.comments ? comments.get(id) : NO_COMMENTS));
    }
    return apps.get(key);
  }

  return async function handle(request) {
    const url = new URL(request.url);
    if (url.pathname === '/favicon.ico') return new Response(null, { status: 204 });
    if (url.pathname === '/' && request.method === 'GET') {
      return noStore(fs.readFileSync(path.join(clientDir, 'home.html')), 'text/html');
    }
    if (ASSET_PATH.test(url.pathname) && request.method === 'GET') {
      const file = path.join(clientDir, url.pathname);
      const type = ASSET_TYPES[path.extname(file)];
      if (!type || !fs.existsSync(file)) return notFound();
      return new Response(fs.readFileSync(file), { headers: { 'content-type': type } });
    }
    if (url.pathname === '/api/info' && request.method === 'GET') return json(200, { repo: path.basename(repo) });
    if (url.pathname === '/api/events' && request.method === 'GET') return eventsResponse(events, url.searchParams);

    const apiResponse = await api(request);
    if (apiResponse) return apiResponse;

    const match = url.pathname.match(CR_PATH);
    if (!match) return notFound();
    const [, id, kind, n, rest] = match;

    let cr;
    try {
      cr = await store.get(id);
    } catch (err) {
      if (err instanceof StoreError) return notFound(`no CR ${id}`);
      throw err;
    }
    const view = resolveView(cr, kind, Number(n));
    if (!view) return notFound(`CR ${id} has no older revision ${n}`);

    const prefix = kind ? `/cr/${id}/${kind}/${n}` : `/cr/${id}`;
    if (!rest) return new Response(null, { status: 301, headers: { location: `${prefix}/${url.search}` } });
    if (request.method === 'GET' && rest === '/api/description') {
      return noStore(withRevisions(await store.description(id), cr), 'text/markdown');
    }
    if (request.method === 'GET' && rest === '/api/views') {
      return noStore(JSON.stringify(views(cr, view.key)), 'application/json');
    }
    if (rest === '/api/review') {
      if (request.method === 'GET') return json(200, review(cr, view));
      if (request.method === 'POST') return decide(store, cr, view, request);
    }

    if (!view.comments && request.method !== 'GET' && rest.startsWith('/api/comments')) {
      return new Response(JSON.stringify({ error: 'older revisions are read-only: comment on the latest revision' }), {
        status: 403, headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    url.pathname = rest;
    const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
    return appFor(id, view).fetch(new Request(url, { method: request.method, headers: request.headers, body }));
  };
}

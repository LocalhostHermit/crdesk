/*
 * The hub: one request handler for a repo's whole review site.
 *
 * Pages and files:
 *   /                          the home page (diffx/home.html): every CR with its review state
 *   /assets/...                built client files from diffx/dist/client, for the home page
 *   /favicon.ico               204, browsers ask for it on their own
 *
 * The agent's API, under /api/:
 *   /api/info                  { repo }: the repo's folder name
 *   /api/crs, /api/crs/NNN...  list, create and read CRs, add revisions, patches (lib/api.js)
 *   /api/crs/NNN/decisions     a stream (server-sent events) for CR NNN: its current decision
 *                              first, if it has one on its latest revision, then each approve /
 *                              request changes as it happens: data {"cr","state","revision"}.
 *                              A comment line every 30 s keeps idle clients connected (fetch
 *                              drops a body silent for 5 minutes).
 *   POST /api/crs/NNN/ready    after "changes requested" was answered with replies only (no new
 *                              revision): back to pending, so the owner reviews again. Needs an
 *                              agent reply made after the decision. Never clears an approval.
 *
 * One CR's page, NNN. It comes in three views; VIEW below is any one of them:
 *   /cr/NNN/                   diffx for the latest revision (base..head), with comments
 *                              saved in crs/NNN/comments.json
 *   /cr/NNN/since/M/           what changed from revision M to the latest (head M..latest head),
 *                              same comments: its new side is the latest code
 *   /cr/NNN/rev/M/             revision M's full diff, read-only: no comments shown, comment
 *                              writes refused (their line numbers belong to the latest revision)
 *   /cr/NNN, .../rev/M         redirect to the same path with a trailing slash
 *
 * The page calls its APIs relative to itself, so they exist under every view:
 *   VIEW/api/diff, api/comments...  diffx's own API (the agent reads and replies to comments here)
 *   VIEW/api/description       the CR's description, plus a revisions table
 *   VIEW/api/views             the views above, for the page's revision picker
 *   VIEW/api/review            GET the review state; POST { decision, revision } records the
 *                              owner's decision (same-origin only, not on older revisions)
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

const DIFFX_DIST = fileURLToPath(new URL('../diffx/dist/', import.meta.url));
const ASSET_PATH = /^\/assets\/[\w.-]+$/;
const ASSET_TYPES = {
  '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.png': 'image/png',
};
const DECISIONS_PATH = /^\/api\/crs\/(\d{3,})\/decisions$/;
const READY_PATH = /^\/api\/crs\/(\d{3,})\/ready$/;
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

const KEEPALIVE_MS = 30_000;

function decisionStream(subscribers, cr) {
  let subscriber;
  let keepalive;
  const body = new ReadableStream({
    start(controller) {
      const send = (current) => {
        const state = reviewState(current);
        if (state !== 'approved' && state !== 'changes') return;
        controller.enqueue(`data: ${JSON.stringify({ cr: current.id, state, revision: current.revisions.at(-1).n })}\n\n`);
      };
      subscriber = send;
      subscribers.add(send);
      controller.enqueue(': connected\n\n');
      keepalive = setInterval(() => controller.enqueue(': keepalive\n\n'), KEEPALIVE_MS);
      send(cr);
    },
    cancel() {
      clearInterval(keepalive);
      subscribers.delete(subscriber);
    },
  }).pipeThrough(new TextEncoderStream());
  return new Response(body, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function withRevisions(description, cr) {
  if (cr.revisions.length < 2) return description;
  const rows = cr.revisions.map((r) => {
    const note = (r.note ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
    return `| ${r.n} | \`${r.head.slice(0, 7)}\` | ${r.createdAt.slice(0, 16).replace('T', ' ')} UTC | ${note} |`;
  });
  return `${description.trimEnd()}\n\n## Revisions\n\n| # | Commit | Added | Note |\n|---|---|---|---|\n${rows.join('\n')}\n`;
}

export async function createHub({ repo }) {
  const serverFile = path.join(DIFFX_DIST, 'server.mjs');
  const clientDir = path.join(DIFFX_DIST, 'client');
  if (!fs.existsSync(serverFile) || !['index.html', 'home.html'].every((f) => fs.existsSync(path.join(clientDir, f)))) {
    throw new Error('diffx is not built: run npm run build:diffx');
  }
  const { createApp } = await import(pathToFileURL(serverFile).href);

  process.chdir(repo);
  const streams = new Map(); // CR id -> its open /api/crs/NNN/decisions streams
  const subscribersFor = (id) => {
    if (!streams.has(id)) streams.set(id, new Set());
    return streams.get(id);
  };
  const store = openStore(repo, (cr) => { for (const send of subscribersFor(cr.id)) send(cr); });
  const api = createApi(store);
  const comments = new Map(); // id -> FileCommentStore, one per CR for the life of the process
  const apps = new Map(); // `${id}:${view key}` -> diffx app

  function commentsFor(id) {
    if (!comments.has(id)) comments.set(id, new FileCommentStore(path.join(store.root, id, 'comments.json')));
    return comments.get(id);
  }

  // Has the agent replied to any thread since `decision` was made?
  async function answered(id, decision) {
    const since = Date.parse(decision.at);
    return (await commentsFor(id).getAll()).some((c) =>
      c.replies.some((r) => (r.author ?? 'agent') === 'agent' && r.createdAt > since));
  }

  function appFor(id, view) {
    const key = `${id}:${view.key}`;
    if (!apps.has(key)) {
      apps.set(key, createApp(clientDir, [view.range], view.comments ? commentsFor(id) : NO_COMMENTS));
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

    const stream = url.pathname.match(DECISIONS_PATH);
    if (stream && request.method === 'GET') {
      try {
        return decisionStream(subscribersFor(stream[1]), await store.get(stream[1]));
      } catch (err) {
        if (err instanceof StoreError) return json(err.status, { error: err.message });
        throw err;
      }
    }

    const ready = url.pathname.match(READY_PATH);
    if (ready) {
      if (request.method !== 'POST') return json(405, { error: 'use POST' });
      try {
        const cr = await store.readyForReview(ready[1], (d) => answered(ready[1], d));
        return json(200, { ...cr, review: reviewState(cr) });
      } catch (err) {
        if (err instanceof StoreError) return json(err.status, { error: err.message });
        throw err;
      }
    }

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

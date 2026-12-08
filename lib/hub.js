/*
 * The hub: one request handler for a repo's whole review site.
 *
 *   /api/crs...      CR API (lib/api.js)
 *   /cr/NNN/...      diffx for CR NNN: its latest revision's base..head, with comments
 *                    saved in crs/NNN/comments.json
 *   /cr/NNN/api/description   the CR's description (markdown), shown in the page's panel
 *   /cr/NNN          redirects to /cr/NNN/ (the diffx page loads everything relative to it)
 *   /favicon.ico     204, browsers ask for it on their own
 *
 * diffx runs git in the current directory, so createHub changes into the repo: one repo
 * per process.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openStore, StoreError } from './store.js';
import { createApi } from './api.js';
import { FileCommentStore } from './comments.js';

const DIFFX_DIST = fileURLToPath(new URL('../diffx/dist/', import.meta.url));
const CR_PATH = /^\/cr\/(\d{3,})(\/.*)?$/;

function notFound(message = 'not found') {
  return new Response(message, { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export async function createHub({ repo }) {
  const serverFile = path.join(DIFFX_DIST, 'server.mjs');
  const clientDir = path.join(DIFFX_DIST, 'client');
  if (!fs.existsSync(serverFile) || !fs.existsSync(path.join(clientDir, 'index.html'))) {
    throw new Error('diffx is not built: run npm run build:diffx');
  }
  const { createApp } = await import(pathToFileURL(serverFile).href);

  process.chdir(repo);
  const store = openStore(repo);
  const api = createApi(store);
  const comments = new Map(); // id -> FileCommentStore, one per CR for the life of the process
  const apps = new Map(); // id -> { n, app } for the CR's latest revision

  async function appFor(id) {
    const rev = (await store.get(id)).revisions.at(-1);
    const cached = apps.get(id);
    if (cached?.n === rev.n) return cached.app;
    if (!comments.has(id)) comments.set(id, new FileCommentStore(path.join(store.root, id, 'comments.json')));
    const app = createApp(clientDir, [`${rev.base}..${rev.head}`], comments.get(id));
    apps.set(id, { n: rev.n, app });
    return app;
  }

  return async function handle(request) {
    const url = new URL(request.url);
    if (url.pathname === '/favicon.ico') return new Response(null, { status: 204 });

    const apiResponse = await api(request);
    if (apiResponse) return apiResponse;

    const match = url.pathname.match(CR_PATH);
    if (!match) return notFound();
    const [, id, rest] = match;

    let app;
    try {
      app = await appFor(id);
    } catch (err) {
      if (err instanceof StoreError) return notFound(`no CR ${id}`);
      throw err;
    }
    if (!rest) return new Response(null, { status: 301, headers: { location: `/cr/${id}/${url.search}` } });
    if (rest === '/api/description' && request.method === 'GET') {
      return new Response(await store.description(id), {
        headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-store' },
      });
    }

    url.pathname = rest;
    const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
    return app.fetch(new Request(url, { method: request.method, headers: request.headers, body }));
  };
}

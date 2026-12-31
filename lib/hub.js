/*
 * The hub: one request handler serving the reviews of one or more repos.
 *
 * Hub level:
 *   /                          the home page (diffx/home.html): every repo's CRs with their state
 *   /assets/...                built client files from diffx/dist/client, for every page
 *   /favicon.svg, /favicon.ico the icon (an SVG; browsers ask for /favicon.ico on their own)
 *   GET  /api/repos            the repos served: [{ key, path, url }]
 *   POST /api/repos            { path } adds a git repo (any folder inside it): 201 { key, path,
 *                              url }, or 200 with the same if it is already served
 *   DELETE /api/repos          { path } stops serving that repo (its data stays): 200, or 404
 *   GET  /api/settings         the page settings shared by every repo (diffx's settings file); PUT
 *                              merges changes into them
 *   GET  /api/update           { current, latest, url, newer }: is a newer release of the hub out;
 *                              with `failed` (its last error line) when the last update failed
 *   POST /api/update           pull, rebuild and restart the hub in the background (202), as `update`
 *
 * Each repo is served under REPO = /r/<key>/, key = its folder name (made unique). Its data stays
 * in <repo>/<DATA_DIR>/.
 *
 * The agent's API, under REPO/api/:
 *   REPO/api/crs, REPO/api/crs/NNN...  list, create and read CRs, add revisions, patches (lib/api.js)
 *   REPO/api/crs/NNN/decisions a stream (server-sent events) for CR NNN: its current decision
 *                              first, if it has one on its latest revision, then each approve /
 *                              request changes as it happens: data {"cr","state","revision",
 *                              "sent"} ("sent": true when the owner sent more comments with Send
 *                              to agent). Cancelling the CR sends state "cancelled", with "base":
 *                              its latest base, where any CRs stacked on it go.
 *   REPO/api/decisions         the same stream for every CR of the repo, from now on (no current
 *                              decisions first): what `crdesk watch` reads. With ?agent=ID, only
 *                              the CRs agent session ID works on, and those no session has.
 *   X-Crdesk-Agent: ID         on a request that creates a CR, adds a revision, replies or says
 *                              ready, makes session ID the CR's agent (the last one wins).
 *                              A comment line every 30 s keeps idle clients connected (fetch
 *                              drops a body silent for 5 minutes).
 *   GET REPO/api/crs/NNN/guide/check  the walkthrough checked against the latest revision's diff:
 *                              { steps, other, uncovered (changed lines in no block), notCovered
 *                              [{ file, lines }], errors (blocks that match nothing) }
 *   POST REPO/api/crs/NNN/ready  after "changes requested" was answered with replies only (no new
 *                              revision): back to pending, so the owner reviews again. Needs an
 *                              agent reply made after the decision. Never clears an approval.
 *   POST REPO/api/crs/NNN/revisions, POST .../ready  refused (409) while the owner has sent
 *                              comments the agent hasn't read (see VIEW/api/comments below).
 *
 * One CR's page, NNN. It comes in three views; VIEW below is any one of them:
 *   REPO/cr/NNN/               diffx for the latest revision (base..head), with comments
 *                              saved in crs/NNN/comments.json
 *   REPO/cr/NNN/since/M/       what changed from revision M to the latest (head M..latest head;
 *                              when the base moved, revision M's change replayed onto the latest
 *                              base..latest head), same comments: its new side is the latest code
 *   REPO/cr/NNN/rev/M/         revision M's full diff, read-only: no comments shown, comment
 *                              writes refused (their line numbers belong to the latest revision)
 *   REPO/cr/NNN, .../rev/M     redirect to the same path with a trailing slash
 *   REPO/cr/NNN/preview/close  POST: the page closed its preview; the preview port stops showing it
 *   REPO/cr/NNN/preview        the CR's registered server: points the preview port (lib/preview.js)
 *                              at it, then redirects there
 *
 * The page calls its APIs relative to itself, so they exist under every view:
 *   VIEW/api/diff, api/comments...  diffx's own API (the agent reads and replies to comments here).
 *                              A GET of the latest view's comments without X-Review-Page (which
 *                              the CR page sends) is the agent reading them: saved as agentReadAt.
 *   VIEW/api/description       the CR's description, plus a revisions table
 *   VIEW/api/views             the views above, for the page's revision picker
 *   VIEW/api/comment-places    where each comment sits in the latest revision: its line numbers
 *                              carried through git's diff from the revision it was written on
 *                              (latest view only; see places.js)
 *   VIEW/api/guide             the walkthrough (markdown) on the latest view; 404 on the others
 *                              or if there is none
 *   VIEW/api/diff, api/guide and api/comment-places carry X-Crdesk-Revision: the CR's latest
 *                              revision when they were made, so an open page can tell its diff
 *                              is older than the walkthrough or places it fetches later.
 *   VIEW/api/chat              the CR's chat, the same under every view: GET lists it, POST { body, author } adds a message
 *                              (the owner's from the page only; the agent's only after one of
 *                              the owner's); each owner message goes to the decision streams
 *   VIEW/api/review            GET the CR's id, title, branch (one that holds its latest head,
 *                              or null), review state, sentAt, and the next CR to review
 *                              (next: { id, title } or null); POST { decision,
 *                              revision } records the owner's decision: approved, changes, send
 *                              (more comments while changes are requested) or clear (same-origin
 *                              only, not on older revisions); changes and send are refused (409)
 *                              when no open thread has something new for the agent
 *
 * diffx runs git in each repo through createApp's `cwd` option, so repos don't share a folder.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openStore, StoreError, reviewState } from './store.js';
import { migrateRepo } from './migrate.js';
import { NAME, REF_PREFIX } from './name.js';
import { createApi, readJson, sameOrigin } from './api.js';
import { FileCommentStore } from './comments.js';
import { commentPlaces } from './places.js';
import { branchesContaining, replayOnto, repoRoot, updateRef } from './git.js';
import { installKind } from './update.js';
import { reviewOrder } from './order.js';
import { refusal, tailnetName } from './origin.js';

const DIFFX_DIST = fileURLToPath(new URL('../diffx/dist/', import.meta.url));
// The hub's own folder, named by a link that survives upgrades: Homebrew's opt link, or the
// "current" link install.sh keeps next to each version.
const OWN_DIR = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const HUB_DIR = installKind(OWN_DIR) === 'script'
  ? path.join(path.dirname(OWN_DIR), 'current')
  : OWN_DIR.replace(/([\\/])Cellar[\\/]crdesk[\\/][^\\/]+[\\/]libexec$/, '$1opt$1crdesk$1libexec');
const ASSET_PATH = /^\/assets\/[\w.-]+$/;
// Asset file names carry a hash of their content, so a browser can keep them for good.
const ASSET_CACHE = 'public, max-age=31536000, immutable';
const ASSET_TYPES = {
  '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.png': 'image/png',
};
const DECISIONS_PATH = /^\/api\/crs\/(\d{3,})\/decisions$/;
const ALL_DECISIONS_PATH = '/api/decisions';
const REPLY_PATH = /^\/api\/comments\/[^/]+\/replies$/;
const READY_PATH = /^\/api\/crs\/(\d{3,})\/ready$/;
const REVISIONS_PATH = /^\/api\/crs\/(\d{3,})\/revisions$/;
const GUIDE_CHECK_PATH = /^\/api\/crs\/(\d{3,})\/guide\/check$/;
const REPO_PATH = /^\/r\/([\w.-]+)(\/.*)?$/;
const CR_PATH = /^\/cr\/(\d{3,})(?:\/(rev|since)\/(\d+))?(\/.*)?$/;

const NO_COMMENTS = {
  getAll: async () => [],
  add: async () => null,
  update: async () => null,
  remove: async () => false,
  addReply: async () => null,
  removeReply: async () => null,
};

function notFound(message = 'not found') {
  return new Response(message, { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

function noStore(body, type) {
  return new Response(body, { headers: { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' } });
}

/**
 * Marks a CR page's response with the CR's latest revision number when it was made, so a page left
 * open can tell a walkthrough or comment places for a newer revision from the diff it shows.
 */
function withRevision(res, cr) {
  const headers = new Headers(res.headers);
  headers.set('x-crdesk-revision', String(cr.revisions.at(-1).n));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

const replays = new Map(); // repo, old base, old head, new base -> the replayed commit, or null

/**
 * Which diff a URL shows, or null for a missing or latest revision. "Since revision N" replays
 * N's change onto the latest base first when the base moved, so only the CR's own changes show.
 */
async function resolveView(repo, cr, kind, n) {
  const latest = cr.revisions.at(-1);
  if (!kind) return { key: `latest:${latest.n}`, range: `${latest.base}..${latest.head}`, comments: true };
  const rev = cr.revisions.find((r) => r.n === n);
  if (!rev || rev === latest) return null;
  if (kind === 'rev') return { key: `rev:${n}`, range: `${rev.base}..${rev.head}`, comments: false };
  let from = rev.head;
  if (rev.base !== latest.base) {
    const key = `${repo}\0${rev.base}\0${rev.head}\0${latest.base}`;
    if (!replays.has(key)) {
      replays.set(key, replayOnto(repo, rev.base, rev.head, latest.base).then(async (replayed) => {
        if (!replayed) return null;
        await updateRef(repo, `${REF_PREFIX}/${cr.id}/since-${n}`, replayed.commit);
        return replayed.commit;
      }).catch((err) => {
        replays.delete(key);
        throw err;
      }));
    }
    from = (await replays.get(key)) ?? rev.head;
  }
  return { key: `since:${n}:${latest.n}`, range: `${from}..${latest.head}`, comments: true };
}

function views(base, cr, currentKey) {
  const latest = cr.revisions.at(-1);
  const older = cr.revisions.slice(0, -1).reverse();
  const root = `${base}/cr/${cr.id}/`;
  const list = [{ key: `latest:${latest.n}`, label: `Revision ${latest.n} (latest)`, href: root, comments: true }];
  for (const r of older) {
    const moved = r.base !== latest.base ? ', base moved' : '';
    list.push({ key: `since:${r.n}:${latest.n}`, label: `Changes since revision ${r.n}${moved}`, href: `${root}since/${r.n}/`, comments: true });
  }
  for (const r of older) list.push({ key: `rev:${r.n}`, label: `Revision ${r.n}`, href: `${root}rev/${r.n}/`, comments: false });
  return list.map(({ key, label, href, comments }) => ({ label, href, comments, current: key === currentKey }));
}

/** The open CR after `cr` in review order (lib/order.js): { id, title }, or null on the last. */
function nextCr(all, cr) {
  // this CR stays in the line even when shipped, so it still has a next
  const order = reviewOrder(all.filter((c) => c.status === 'open' || c.id === cr.id));
  const next = order[order.findIndex((c) => c.id === cr.id) + 1];
  return next ? { id: next.id, title: next.title } : null;
}

function review(cr, view, branch, next = null) {
  return {
    cr: cr.id,
    title: cr.title,
    branch,
    state: reviewState(cr),
    latest: cr.revisions.at(-1).n,
    decision: cr.decision ?? null,
    shipped: cr.shippedAt ?? null,
    sentAt: cr.sentAt ?? null,
    threadSentAt: cr.threadSentAt ?? {},
    canDecide: view.comments && cr.status === 'open',
    cancelled: cr.cancelledAt ?? null,
    home: '/',
    next,
  };
}

/** The agent session a request comes from (its X-Crdesk-Agent header), or null. */
function agentOf(request) {
  const agent = request.headers.get('x-crdesk-agent')?.trim().slice(0, 200);
  return agent || null;
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** When the owner wrote in a thread: the comment itself and each of their replies. */
const ownerTimes = (c) => [c.createdAt, ...c.replies.filter((r) => r.author === 'user').map((r) => r.createdAt)];

/** When thread `c` was last sent to the agent (ms): with all the owner's comments, or alone. */
const threadSent = (cr, c) =>
  Math.max(cr.sentAt ? Date.parse(cr.sentAt) : -Infinity, cr.threadSentAt?.[c.id] ? Date.parse(cr.threadSentAt[c.id]) : -Infinity);

/**
 * Records the owner's decision. "changes" needs an open thread where the owner wrote last, and
 * "send" an owner message written since the last send, so the agent is never woken with nothing
 * to act on.
 */
async function decide(store, cr, view, request, branch, comments) {
  if (!sameOrigin(request)) return json(403, { error: 'decisions are made on the review page' });
  if (!view.comments) return json(403, { error: 'decide on the latest revision' });
  try {
    const input = await readJson(request);
    const open = (await comments.getAll()).filter((c) => c.status === 'open');
    const ownerLast = (c) => (c.replies.at(-1)?.author ?? 'user') === 'user';
    const newSince = (c) => ownerTimes(c).some((t) => t > threadSent(cr, c));
    if (input?.decision === 'changes' && !open.some(ownerLast)) {
      return json(409, { error: 'nothing for the agent to act on: add a comment first' });
    }
    if (input?.decision === 'send' && !open.some(newSince)) {
      return json(409, { error: 'no comments added since changes were requested' });
    }
    if (input?.decision === 'thread') {
      if (typeof input.comment !== 'string') return json(400, { error: '"thread" needs the comment it sends' });
      const thread = open.find((c) => c.id === input.comment);
      if (!thread) return json(409, { error: 'that thread is resolved or gone' });
      if (!newSince(thread)) return json(409, { error: 'nothing new in that thread to send' });
      input.where = `${thread.filePath}:${thread.lineNumber}`;
    }
    return json(200, review(await store.decide(cr.id, input), view, branch));
  } catch (err) {
    if (err instanceof StoreError) return json(err.status, { error: err.message });
    throw err;
  }
}

const KEEPALIVE_MS = 30_000;

/**
 * Streams the owner's decision on a CR each time one is made, its cancelling, and each chat
 * message the owner writes on it (state "chat"), for the CRs
 * `ownedByAgent(cr)` says belong to the listening agent (all by default). With `startWith` (a CR), its decision as it
 * stands now is sent first.
 */
function decisionStream(subscribers, startWith = null, ownedByAgent = () => true) {
  let subscriber;
  let keepalive;
  const body = new ReadableStream({
    start(controller) {
      const send = (cr, event = null) => {
        if (!ownedByAgent(cr)) return;
        const latest = cr.revisions.at(-1);
        if (event?.chat) {
          controller.enqueue(`data: ${JSON.stringify({ cr: cr.id, state: 'chat', revision: latest.n, sent: false })}\n\n`);
          return;
        }
        if (cr.status === 'cancelled') {
          controller.enqueue(`data: ${JSON.stringify({ cr: cr.id, state: 'cancelled', revision: latest.n, sent: false, base: latest.base })}\n\n`);
          return;
        }
        const state = reviewState(cr);
        if (state !== 'approved' && state !== 'changes') return;
        const sent = state === 'changes' && !!cr.decision.sent;
        const thread = state === 'changes' ? cr.decision.thread?.where ?? null : null;
        controller.enqueue(`data: ${JSON.stringify({ cr: cr.id, state, revision: latest.n, sent, ...(thread ? { thread } : {}) })}\n\n`);
      };
      subscriber = send;
      subscribers.add(send);
      controller.enqueue(': connected\n\n');
      keepalive = setInterval(() => controller.enqueue(': keepalive\n\n'), KEEPALIVE_MS);
      if (startWith) send(startWith);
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** An ISO time in this machine's time zone, e.g. "9 Dec 2026, 11:00 PST". */
function localTime(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  const zone = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName').value;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())} ${zone}`;
}

function withRevisions(description, cr) {
  if (cr.revisions.length < 2) return description;
  const rows = cr.revisions.map((r) => {
    const note = (r.note ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
    return `| ${r.n} | \`${r.head.slice(0, 7)}\` | ${localTime(r.createdAt)} | ${note} |`;
  });
  return `${description.trimEnd()}\n\n## Revisions\n\n| # | Commit | Added | Note |\n|---|---|---|---|\n${rows.join('\n')}\n`;
}

/** One repo's site: handles paths with its /r/<key> prefix already removed. */
function openRepo(repo, base, { createApp, buildGuide, uncoveredLines }, clientDir, preview) {
  const streams = new Map(); // CR id -> its open /api/crs/NNN/decisions streams
  const subscribersFor = (id) => {
    if (!streams.has(id)) streams.set(id, new Set());
    return streams.get(id);
  };
  const everyCr = new Set(); // open /api/decisions streams
  const store = openStore(repo, (cr) => { for (const send of [...subscribersFor(cr.id), ...everyCr]) send(cr); });
  const api = createApi(store, {
    openThreads: async (id) => (await commentsFor(id).getAll()).filter((c) => c.status !== 'resolved').length,
  });
  const comments = new Map(); // id -> FileCommentStore, one per CR for the life of the process
  const apps = new Map(); // `${id}:${view key}:${range}` -> diffx app (a restack moves a revision's range)

  function commentsFor(id) {
    if (!comments.has(id)) comments.set(id, new FileCommentStore(path.join(store.root, id, 'comments.json'), repo));
    return comments.get(id);
  }

  // The CR's chat, one thread for the whole CR across revisions: crs/NNN/chat.json, a list of
  // { id, author ('user' | 'agent'), body, createdAt }. FileCommentStore keeps any JSON list.
  const chats = new Map();
  function chatFor(id) {
    if (!chats.has(id)) chats.set(id, new FileCommentStore(path.join(store.root, id, 'chat.json'), repo));
    return chats.get(id);
  }

  /** GET lists the chat; POST { body, author } adds a message. The agent only answers the owner. */
  async function chat(cr, request) {
    const messages = chatFor(cr.id);
    if (request.method === 'GET') return json(200, await messages.getAll());
    if (request.method !== 'POST') return json(405, { error: 'GET or POST' });
    if (cr.status !== 'open') return json(409, { error: `CR ${cr.id} is ${cr.status}` });
    const input = await readJson(request);
    const body = typeof input?.body === 'string' ? input.body.trim() : '';
    if (!body) return json(400, { error: 'a chat message needs a body' });
    const author = input.author === 'user' ? 'user' : 'agent';
    if (author === 'user' && !sameOrigin(request)) return json(403, { error: "the owner's chat messages are written on the review page" });
    const message = await messages.change((list) => {
      if (author === 'agent' && list.at(-1)?.author !== 'user') return false;
      const m = { id: crypto.randomUUID(), author, body, createdAt: new Date().toISOString() };
      list.push(m);
      return m;
    });
    if (!message) return json(409, { error: 'the agent answers the owner in the chat: nothing to answer yet' });
    if (author === 'user') for (const send of [...subscribersFor(cr.id), ...everyCr]) send(cr, { chat: true });
    else if (request.headers.get('x-crdesk-agent')) await store.claim(cr.id, request.headers.get('x-crdesk-agent'));
    return json(201, message);
  }

  // Has the agent replied to any thread since `decision` was made?
  async function answered(id, decision) {
    const since = Date.parse(decision.at);
    return (await commentsFor(id).getAll()).some((c) =>
      c.replies.some((r) => (r.author ?? 'agent') === 'agent' && r.createdAt > since));
  }

  /**
   * True if the owner sent comments or replies (Request changes or Send to agent) that the agent
   * hasn't read since: a revision, "ready" or reply made now would miss them.
   */
  async function unreadSent(id) {
    const cr = await store.get(id);
    if (!cr.sentAt && !cr.threadSentAt) return false;
    const read = cr.agentReadAt ? Date.parse(cr.agentReadAt) : 0;
    return (await commentsFor(id).getAll()).some((c) => {
      const sent = threadSent(cr, c);
      return c.status === 'open' && ownerTimes(c).some((t) => t > read && t <= sent);
    });
  }
  /** A reply's body is the agent's: its author is "agent" or not given (the page sends "user"). */
  function agentAuthored(body) {
    try {
      return (JSON.parse(Buffer.from(body).toString('utf8')).author ?? 'agent') === 'agent';
    } catch {
      return false;
    }
  }
  const UNREAD = (id) => json(409, { error: `the owner sent comments on CR ${id} you haven't read: read them (GET .../cr/${id}/api/comments) and reply, then try again` });

  // Viewed ticks for each CR's latest revision, kept when a new revision comes: each tick holds
  // the content it was made on, so the page clears only those whose file or step lines changed.
  const viewedByCr = new Map();
  function appFor(id, view) {
    const key = `${id}:${view.key}:${view.range}`;
    if (!apps.has(key)) {
      if (view.comments && !viewedByCr.has(id)) viewedByCr.set(id, new Map());
      const viewed = view.comments ? viewedByCr.get(id) : undefined;
      const sentAt = async () => {
        const { sentAt: at } = await store.get(id);
        return at ? Date.parse(at) : null;
      };
      apps.set(key, createApp(clientDir, [view.range], view.comments ? commentsFor(id) : NO_COMMENTS, { cwd: repo, sentAt, viewed }));
    }
    return apps.get(key);
  }

  return async function handle(request) {
    const url = new URL(request.url);
    if (url.pathname === ALL_DECISIONS_PATH && request.method === 'GET') {
      // ?agent=<session>: only the CRs that session works on, and those no session has claimed
      const agent = url.searchParams.get('agent');
      const ownedByAgent = (cr) => !agent || !cr.agent || cr.agent === agent;
      return decisionStream(everyCr, null, ownedByAgent);
    }
    const agent = agentOf(request);
    const stream = url.pathname.match(DECISIONS_PATH);
    if (stream && request.method === 'GET') {
      try {
        return decisionStream(subscribersFor(stream[1]), await store.get(stream[1]));
      } catch (err) {
        if (err instanceof StoreError) return json(err.status, { error: err.message });
        throw err;
      }
    }

    const check = url.pathname.match(GUIDE_CHECK_PATH);
    if (check && request.method === 'GET') {
      try {
        const cr = await store.get(check[1]);
        const guide = await store.guide(cr.id);
        if (guide === null) return json(404, { error: `CR ${cr.id} has no walkthrough` });
        const g = buildGuide(await store.patch(cr.id, cr.revisions.at(-1).n), guide);
        return json(200, {
          revision: cr.revisions.at(-1).n,
          steps: g.steps.length,
          other: g.other.length,
          uncovered: uncoveredLines(g),
          notCovered: g.notCovered.map((s) => ({ file: s.file, lines: s.rows.map((r) => `${r.t === 'add' ? '+' : '-'}${r.s}`) })),
          errors: g.errors,
        });
      } catch (err) {
        if (err instanceof StoreError) return json(err.status, { error: err.message });
        throw err;
      }
    }

    const ready = url.pathname.match(READY_PATH);
    if (ready) {
      if (request.method !== 'POST') return json(405, { error: 'use POST' });
      if (await unreadSent(ready[1]).catch(() => false)) return UNREAD(ready[1]);
      try {
        const cr = await store.readyForReview(ready[1], (d) => answered(ready[1], d));
        if (agent) await store.claim(cr.id, agent);
        return json(200, { ...cr, review: reviewState(cr) });
      } catch (err) {
        if (err instanceof StoreError) return json(err.status, { error: err.message });
        throw err;
      }
    }

    const revise = url.pathname.match(REVISIONS_PATH);
    if (revise && request.method === 'POST' && (await unreadSent(revise[1]).catch(() => false))) return UNREAD(revise[1]);

    const apiResponse = await api(request);
    if (apiResponse) {
      if (agent && request.method === 'POST' && apiResponse.ok) {
        // a CR created (POST /api/crs) or revised by this session becomes its CR
        const id = revise?.[1] ?? (url.pathname === '/api/crs' ? (await apiResponse.clone().json()).id : null);
        if (id) await store.claim(id, agent);
      }
      return apiResponse;
    }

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
    const view = await resolveView(repo, cr, kind, Number(n));
    if (!view) return notFound(`CR ${id} has no older revision ${n}`);

    const prefix = `${base}/cr/${id}${kind ? `/${kind}/${n}` : ''}`;
    if (!rest) return new Response(null, { status: 301, headers: { location: `${prefix}/${url.search}` } });
    // The CR page's Preview link: the preview port shows this CR's server from now on
    if (request.method === 'GET' && rest === '/preview' && !kind) {
      if (!preview) return notFound('previews are off on this hub');
      if (!cr.preview) return notFound(`CR ${id} has no preview: the agent registers its server's port with PUT /api/crs/${id}/preview`);
      preview.open(cr.preview.port, prefix);
      const host = (request.headers.get('host') ?? url.host).replace(/:\d+$/, '');
      return new Response(null, { status: 302, headers: { location: `http://${host}:${preview.port}/`, 'cache-control': 'no-store' } });
    }
    // ... and closes it again when the page closes its panel or goes away
    if (request.method === 'POST' && rest === '/preview/close' && !kind) {
      preview?.close(prefix);
      return new Response(null, { status: 204 });
    }
    if (request.method === 'GET' && rest === '/api/description') {
      return noStore(withRevisions(await store.description(id), cr), 'text/markdown');
    }
    if (request.method === 'GET' && rest === '/api/guide') {
      const guide = kind ? null : await store.guide(id);
      if (guide === null) return notFound(kind ? 'the walkthrough covers the latest revision' : `CR ${id} has no walkthrough`);
      return withRevision(noStore(guide, 'text/markdown'), cr);
    }
    if (request.method === 'GET' && rest === '/api/comment-places') {
      if (kind) return notFound('comment places are for the latest revision');
      return withRevision(noStore(JSON.stringify(await commentPlaces(repo, cr, await commentsFor(id).getAll())), 'application/json'), cr);
    }
    if (request.method === 'GET' && rest === '/api/views') {
      return noStore(JSON.stringify(views(base, cr, view.key)), 'application/json');
    }
    if (rest === '/api/chat') {
      try {
        return await chat(cr, request);
      } catch (err) {
        if (err instanceof StoreError) return json(err.status, { error: err.message });
        throw err;
      }
    }
    if (rest === '/api/review') {
      const [branch = null] = await branchesContaining(repo, cr.revisions.at(-1).head);
      if (request.method === 'GET') return json(200, { ...review(cr, view, branch, nextCr(await store.list(), cr)), preview: preview && cr.preview && !kind ? cr.preview.port : null });
      if (request.method === 'POST') return decide(store, cr, view, request, branch, commentsFor(cr.id));
    }

    if (!view.comments && request.method !== 'GET' && rest.startsWith('/api/comments')) {
      return new Response(JSON.stringify({ error: 'older revisions are read-only: comment on the latest revision' }), {
        status: 403, headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    // The CR page marks its reads with X-Review-Page; an agent's (curl, Node's fetch) aren't
    // marked. An agent reading the latest comments is recorded, so the hub knows what it has seen.
    if (request.method === 'GET' && rest === '/api/comments' && view.comments && !request.headers.has('x-review-page')) {
      await store.markRead(id);
    }

    url.pathname = rest;
    const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
    // A reply written without the comments the owner sent since the agent's last read would
    // answer an old thread and miss the new ones: like a revision or "ready", it waits for a read.
    if (request.method === 'POST' && view.comments && REPLY_PATH.test(rest) && agentAuthored(body)
      && (await unreadSent(id).catch(() => false))) return UNREAD(id);
    const res = await appFor(id, view).fetch(new Request(url, { method: request.method, headers: request.headers, body }));
    if (agent && request.method === 'POST' && res.ok && REPLY_PATH.test(rest)) await store.claim(id, agent);
    return rest === '/api/diff' ? withRevision(res, cr) : res;
  };
}

/** The hub for `repos` (paths inside git repos); more can be added with `handle.addRepo(path)`. */
/** `preview`: the preview port's { port, open(port) } (lib/preview.js), or null for no previews */
export async function createHub({ repos = [], checkUpdate = null, startUpdate = null, tailnet = tailnetName(), preview = null }) {
  const serverFile = path.join(DIFFX_DIST, 'server.mjs');
  const clientDir = path.join(DIFFX_DIST, 'client');
  if (!fs.existsSync(serverFile) || !fs.existsSync(path.join(DIFFX_DIST, 'guide.mjs')) || !['index.html', 'home.html'].every((f) => fs.existsSync(path.join(clientDir, f)))) {
    throw new Error('diffx is not built: run npm run build:diffx');
  }
  const lib = {
    ...(await import(pathToFileURL(serverFile).href)),
    ...(await import(pathToFileURL(path.join(DIFFX_DIST, 'guide.mjs')).href)),
  };

  const sites = new Map(); // key -> { key, path, handle }

  async function addRepo(dir) {
    const root = await repoRoot(path.resolve(dir));
    if (!root) throw new StoreError(400, `not inside a git repository: ${dir}`);
    for (const site of sites.values()) if (site.path === root) return { site, added: false };
    migrateRepo(root);
    const name = path.basename(root).replace(/[^\w.-]/g, '_') || 'repo';
    let key = name;
    for (let i = 2; sites.has(key); i++) key = `${name}-${i}`;
    const site = { key, path: root, handle: openRepo(root, `/r/${key}`, lib, clientDir, preview) };
    sites.set(key, site);
    return { site, added: true };
  }
  const describe = ({ key, path: p }) => ({ key, path: p, url: `/r/${key}/` });

  for (const dir of repos) await addRepo(dir);

  async function handle(request) {
    const refused = await refusal(request, tailnet);
    if (refused) return json(403, { error: refused });
    const url = new URL(request.url);
    if ((url.pathname === '/favicon.svg' || url.pathname === '/favicon.ico') && request.method === 'GET') {
      const icon = path.join(clientDir, 'favicon.svg');
      if (!fs.existsSync(icon)) return new Response(null, { status: 204 });
      return new Response(fs.readFileSync(icon), { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=86400' } });
    }
    if (url.pathname === '/' && request.method === 'GET') {
      return noStore(fs.readFileSync(path.join(clientDir, 'home.html')), 'text/html');
    }
    if (ASSET_PATH.test(url.pathname) && request.method === 'GET') {
      const file = path.join(clientDir, url.pathname);
      const type = ASSET_TYPES[path.extname(file)];
      if (!type || !fs.existsSync(file)) return notFound();
      return new Response(fs.readFileSync(file), { headers: { 'content-type': type, 'cache-control': ASSET_CACHE } });
    }
    if (url.pathname === '/api/settings') {
      if (request.method === 'GET') return json(200, lib.loadSettings());
      if (request.method === 'PUT') return json(200, lib.saveSettings(await readJson(request)));
      return json(405, { error: 'use GET or PUT' });
    }
    if (url.pathname === '/api/update' && request.method === 'GET') {
      const status = checkUpdate ? await checkUpdate() : { current: null, latest: null, url: null, newer: false };
      const failed = startUpdate?.failure?.();
      return json(200, failed ? { ...status, failed } : status);
    }
    if (url.pathname === '/api/update' && request.method === 'POST') {
      if (!startUpdate) return json(501, { error: "this hub can't update itself" });
      const { status, body } = startUpdate();
      return json(status, body);
    }
    if (url.pathname === '/api/repos') {
      if (request.method === 'GET') return json(200, [...sites.values()].map(describe));
      if (!['POST', 'DELETE'].includes(request.method)) return json(405, { error: 'use GET, POST or DELETE' });
      try {
        const body = await readJson(request);
        if (typeof body.path !== 'string' || body.path === '') throw new StoreError(400, 'path is required');
        if (request.method === 'DELETE') {
          const root = (await repoRoot(path.resolve(body.path))) ?? path.resolve(body.path);
          const site = [...sites.values()].find((s) => s.path === root);
          if (!site) return json(404, { error: `not served: ${body.path}` });
          sites.delete(site.key);
          return json(200, describe(site));
        }
        const { site, added } = await addRepo(body.path);
        return json(added ? 201 : 200, describe(site));
      } catch (err) {
        if (err instanceof StoreError) return json(err.status, { error: err.message });
        throw err;
      }
    }

    const match = url.pathname.match(REPO_PATH);
    if (!match) return notFound();
    const [, key, rest] = match;
    const site = sites.get(key);
    if (!site) return notFound(`no repo ${key}`);
    if (!rest) return new Response(null, { status: 301, headers: { location: `/r/${key}/${url.search}` } });
    if (rest === '/') return new Response(null, { status: 302, headers: { location: `/${url.search}` } });
    url.pathname = rest;
    const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
    return site.handle(new Request(url, { method: request.method, headers: request.headers, body }));
  }

  handle.addRepo = async (dir) => describe((await addRepo(dir)).site);
  return handle;
}

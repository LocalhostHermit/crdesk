/*
 * State-space test: every action the owner and the agent can take, tried from every state one CR
 * can reach, against the real hub and store in a temp repo. States are told apart by what decides
 * the next step (status, review state, revision count, comment and read state), each is explored
 * once (breadth-first, its files saved and put back), and every step is checked against the rules
 * the guide and the page promise.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHub } from '../lib/hub.js';

process.env.HOME = process.env.USERPROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'crdesk-home-'));
const built = fs.existsSync(new URL('../diffx/dist/server.mjs', import.meta.url));
const skip = !built && 'diffx is not built: run npm run build:diffx';

const MAX_REVISIONS = 3;
const MAX_COMMENTS = 2;
const MAX_REPLIES = 3;

/**
 * A repo with main, three stacked heads (h1..h3, one line each), and the same three rebased onto
 * main2 (main plus an unrelated file), so a restack has somewhere to go.
 */
function makeRepo() {
  const repo = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'states-')));
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  const commit = (file, text) => {
    fs.writeFileSync(path.join(repo, file), text);
    git('add', file);
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', file);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  const main = commit('a.txt', 'zero\n');
  const heads = [1, 2, 3].map((n) => commit('a.txt', `zero\n${'line\n'.repeat(n)}`));
  git('switch', '-q', '-c', 'moved', main);
  const main2 = commit('b.txt', 'unrelated\n');
  const moved = [1, 2, 3].map((n) => commit('a.txt', `zero\n${'line\n'.repeat(n)}`));
  git('switch', '-q', 'main');
  return { repo, main, main2, heads, moved };
}

test('every action from every reachable state keeps the review rules', { skip, timeout: 300_000 }, async () => {
  const { repo, main, main2, heads, moved } = makeRepo();
  const hub = await createHub({ repos: [repo], tailnet: async () => null });
  const base = `/r/${path.basename(repo)}`;
  const page = { origin: 'http://127.0.0.1', host: '127.0.0.1', 'x-review-page': '1' };
  const get = (url, headers) => send('GET', url, undefined, headers, false);
  const send = async (method, url, body, headers = {}, tick = true) => {
    // Let the clock move on before an action: the hub orders comments, reads and sends by
    // millisecond times, and real clicks are never in the same millisecond.
    const now = Date.now();
    while (tick && Date.now() === now) { /* wait for the next millisecond */ }
    const res = await hub(new Request(`http://127.0.0.1${base}${url}`, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
    const text = await res.text();
    return { status: res.status, text };
  };
  const created = await send('POST', '/api/crs', { title: 'T', description: 'D', base: main, head: heads[0] });
  assert.equal(created.status, 201, created.text);
  const dir = path.join(repo, '.crdesk', 'crs', '001');

  // The CR's saved files: the whole state, to put back before exploring from it.
  const save = () => Object.fromEntries(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f))]));
  const restore = (files) => {
    for (const f of fs.readdirSync(dir)) if (!(f in files)) fs.rmSync(path.join(dir, f));
    for (const [f, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), data);
  };

  /** What decides the next step, read the way the page reads it (which doesn't mark anything read). */
  async function look() {
    const cr = JSON.parse((await get('/api/crs/001')).text);
    const comments = JSON.parse((await get('/cr/001/api/comments', page)).text);
    const listed = JSON.parse((await get('/api/crs')).text).find((c) => c.id === '001');
    const latest = cr.revisions.at(-1);
    const sent = cr.sentAt ? Date.parse(cr.sentAt) : -Infinity;
    const read = cr.agentReadAt ? Date.parse(cr.agentReadAt) : 0;
    const ownerTimes = (c) => [c.createdAt, ...c.replies.filter((r) => r.author === 'user').map((r) => r.createdAt)];
    const open = comments.filter((c) => c.status === 'open');
    const decidedAt = cr.decision ? Date.parse(cr.decision.at) : Infinity;
    return {
      key: JSON.stringify({
        status: cr.status,
        review: cr.review,
        revisions: cr.revisions.length,
        moved: latest.base === main2,
        ownerWroteLast: open.some((c) => (c.replies.at(-1)?.author ?? 'user') === 'user'),
        unsent: open.some((c) => ownerTimes(c).some((t) => t > sent)),
        unread: open.some((c) => ownerTimes(c).some((t) => t > read && t <= sent)),
        answered: comments.some((c) => c.replies.some((r) => r.author === 'agent' && r.createdAt > decidedAt)),
      }),
      cr,
      comments,
      listed,
    };
  }

  const actions = {
    // The owner, on the CR page.
    comment: (s) => s.comments.length < MAX_COMMENTS
      && send('POST', '/cr/001/api/comments', { filePath: 'a.txt', side: 'additions', lineNumber: 2, lineContent: 'line', body: 'why?' }, page),
    ownerReply: (s) => s.comments.length > 0 && s.comments[0].replies.length < MAX_REPLIES
      && send('POST', `/cr/001/api/comments/${s.comments[0].id}/replies`, { author: 'user', body: 'and?' }, page),
    approve: (s) => send('POST', '/cr/001/api/review', { decision: 'approved', revision: s.cr.revisions.length }, page),
    changes: (s) => send('POST', '/cr/001/api/review', { decision: 'changes', revision: s.cr.revisions.length }, page),
    sendMore: (s) => send('POST', '/cr/001/api/review', { decision: 'send', revision: s.cr.revisions.length }, page),
    undo: () => send('POST', '/cr/001/api/review', { decision: 'clear' }, page),
    cancel: () => send('POST', '/api/crs/001/cancel'),
    reopen: () => send('POST', '/api/crs/001/reopen'),
    // The agent, with curl.
    read: () => send('GET', '/cr/001/api/comments'),
    agentReply: (s) => s.comments.length > 0 && s.comments[0].replies.length < MAX_REPLIES
      && send('POST', `/cr/001/api/comments/${s.comments[0].id}/replies`, { author: 'agent', body: 'done' }),
    ready: () => send('POST', '/api/crs/001/ready'),
    revise: (s) => {
      const n = s.cr.revisions.length;
      if (n >= MAX_REVISIONS) return false;
      const isMoved = s.cr.revisions.at(-1).base === main2;
      return send('POST', '/api/crs/001/revisions', { base: isMoved ? main2 : main, head: (isMoved ? moved : heads)[n] });
    },
    restack: (s) => {
      if (s.cr.revisions.at(-1).base === main2) return false;
      return send('POST', '/api/crs/001/revisions', { base: main2, head: moved[heads.indexOf(s.cr.revisions.at(-1).head)] });
    },
    ship: () => send('POST', '/api/crs/001/shipped'),
  };

  /** The rules one step must keep. `p` is the state before, `q` after, `res` the answer. */
  function check(name, p, res, q, trail) {
    const P = JSON.parse(p.key);
    const Q = JSON.parse(q.key);
    const where = `${trail.join(' → ')} → ${name}: ${res.status} ${res.text.slice(0, 160)}\nbefore ${p.key}\nafter  ${q.key}`;
    const ok = res.status < 300;
    assert.ok(res.status < 500, `server error\n${where}`);
    assert.equal(q.listed.review, q.cr.review, `the list and the CR disagree\n${where}`);
    if (!ok) assert.equal(q.key, p.key, `a refused request changed the CR\n${where}`);
    if (P.status === 'shipped') {
      assert.equal(Q.status, 'shipped', `a shipped CR left shipped\n${where}`);
      assert.equal(Q.revisions, P.revisions, `a shipped CR took a revision\n${where}`);
      if (['approve', 'changes', 'sendMore', 'undo'].includes(name)) assert.ok(!ok, `a shipped CR took a decision\n${where}`);
    }
    if (P.status === 'cancelled' && ['approve', 'changes', 'sendMore', 'undo', 'revise', 'restack', 'ship'].includes(name)) {
      assert.ok(!ok, `a cancelled CR took ${name}\n${where}`);
    }
    if (name === 'ship' && ok && P.status !== 'shipped') {
      assert.equal(P.review, 'approved', `shipped without an approval at the latest revision\n${where}`);
      assert.equal(Q.status, 'shipped', where);
    }
    if (name === 'reopen' && ok && P.status === 'cancelled') {
      assert.equal(Q.status, 'open', where);
      assert.equal(Q.review, P.review, `reopening changed the review state\n${where}`);
    }
    if (P.status === 'open' && ok) {
      if (name === 'approve') assert.equal(Q.review, 'approved', where);
      if (name === 'changes') {
        assert.ok(P.ownerWroteLast, `changes requested with nothing for the agent to act on\n${where}`);
        assert.equal(Q.review, 'changes', where);
        assert.equal(Q.unsent, false, `comments are still unsent after Request changes\n${where}`);
      }
      if (name === 'sendMore') {
        assert.equal(P.review, 'changes', where);
        assert.ok(P.unsent, `sent with nothing new\n${where}`);
        assert.equal(Q.unsent, false, where);
      }
      if (name === 'restack') {
        assert.equal(Q.revisions, P.revisions, `a restack added a revision\n${where}`);
        assert.equal(Q.review, P.review, `a restack changed the review state\n${where}`);
      }
      if (name === 'revise') {
        assert.equal(Q.revisions, P.revisions + 1, where);
        const after = { approved: 'stale', stale: 'stale', changes: 'pending', pending: 'pending' }[P.review];
        assert.equal(Q.review, after, `a new revision left the review ${Q.review}\n${where}`);
      }
      if (name === 'ready' && P.review === 'changes') {
        assert.ok(P.answered, `ready without a reply since changes were requested\n${where}`);
      }
      if (name === 'read') assert.equal(Q.unread, false, `comments still unread after the agent read them\n${where}`);
    }
    if (P.unread && ['agentReply', 'ready', 'revise', 'restack'].includes(name)) {
      assert.equal(res.status, 409, `the agent acted on a CR with unread comments\n${where}`);
    }
  }

  const start = await look();
  const seen = new Map([[start.key, { files: save(), state: start, trail: [] }]]);
  let frontier = [start.key];
  let steps = 0;
  while (frontier.length) {
    const next = [];
    for (const key of frontier) {
      const { files, state: before, trail } = seen.get(key);
      for (const [name, act] of Object.entries(actions)) {
        restore(files);
        const res = await act(before);
        if (!res) continue;
        steps++;
        const after = await look();
        check(name, before, res, after, trail);
        if (!seen.has(after.key)) {
          seen.set(after.key, { files: save(), state: after, trail: [...trail, name] });
          next.push(after.key);
        }
      }
    }
    frontier = next;
  }
  fs.rmSync(repo, { recursive: true, force: true });
  // Every state in the model can be reached; the counts show the exploration really ran.
  const statuses = new Set([...seen.keys()].map((k) => JSON.parse(k).status));
  assert.deepEqual([...statuses].sort(), ['cancelled', 'open', 'shipped']);
  const reviews = new Set([...seen.keys()].map((k) => JSON.parse(k).review));
  assert.deepEqual([...reviews].sort(), ['approved', 'changes', 'pending', 'stale']);
  console.log(`# explored ${seen.size} states, ${steps} steps`);
});

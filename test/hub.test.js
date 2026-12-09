import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHub } from '../lib/hub.js';
import { listen } from '../lib/http.js';
import { DATA_DIR } from '../lib/name.js';

const built = fs.existsSync(new URL('../diffx/dist/server.mjs', import.meta.url));
const skip = !built && 'diffx is not built: run npm run build:diffx';

let repo;
const startDir = process.cwd();
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
const commit = (file, content, msg) => {
  fs.writeFileSync(path.join(repo, file), content);
  git('add', file);
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', msg);
};

beforeEach(() => {
  repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-')));
  git('init', '-q', '-b', 'main');
  commit('a.txt', 'one\n', 'base');
  git('switch', '-q', '-c', 'feature');
  commit('a.txt', 'one\ntwo\n', 'add two');
  git('switch', '-q', 'main');
});
afterEach(() => {
  process.chdir(startDir);
  fs.rmSync(repo, { recursive: true, force: true });
});

const call = (hub, method, url, body) =>
  hub(new Request(`http://127.0.0.1${url}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));

async function hubWithCr() {
  const hub = await createHub({ repo });
  const res = await call(hub, 'POST', '/api/crs', { title: 'T', description: 'D', base: 'main', head: 'feature' });
  assert.equal(res.status, 201);
  return hub;
}

const comment = { filePath: 'a.txt', side: 'additions', lineNumber: 2, lineContent: 'two', body: 'why?' };

test('a CR is served under /cr/NNN/: its diff, the page and the assets', { skip }, async () => {
  const hub = await hubWithCr();

  const diff = await (await call(hub, 'GET', '/cr/001/api/diff')).json();
  assert.equal(diff.patch, git('diff', '--no-ext-diff', '--no-color', 'main', 'feature') + '\n');

  const redirect = await call(hub, 'GET', '/cr/001');
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), '/cr/001/');

  const page = await (await call(hub, 'GET', '/cr/001/')).text();
  assert.match(page, /<title>diffx - Code Review<\/title>/);
  const script = page.match(/src="\.\/(assets\/index-[^"]+\.js)"/)[1];
  const asset = await call(hub, 'GET', `/cr/001/${script}`);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type'), /javascript/);
});

test('comments are saved to disk and survive a new hub', { skip }, async () => {
  const hub = await hubWithCr();
  const created = await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json();
  await call(hub, 'POST', `/cr/001/api/comments/${created.id}/replies`, { body: 'because' });

  const file = path.join(repo, DATA_DIR, 'crs/001/comments.json');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8'))[0].id, created.id);

  const again = await createHub({ repo });
  const [saved] = await (await call(again, 'GET', '/cr/001/api/comments')).json();
  assert.equal(saved.id, created.id);
  assert.equal(saved.body, 'why?');
  assert.deepEqual(saved.replies.map((r) => r.body), ['because']);

  await call(again, 'PUT', `/cr/001/api/comments/${created.id}`, { status: 'resolved' });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8'))[0].status, 'resolved');
  await call(again, 'DELETE', `/cr/001/api/comments/${created.id}`);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), []);
});

test('a new revision changes the diff and keeps the comments', { skip }, async () => {
  const hub = await hubWithCr();
  await call(hub, 'POST', '/cr/001/api/comments', comment);

  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nthree\n', 'review fix');
  git('switch', '-q', 'main');
  assert.equal((await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' })).status, 201);

  assert.match((await (await call(hub, 'GET', '/cr/001/api/diff')).json()).patch, /\+three/);
  assert.equal((await (await call(hub, 'GET', '/cr/001/api/comments')).json()).length, 1);
});

test('CRs are separate, and unknown paths are 404', { skip }, async () => {
  const hub = await hubWithCr();
  git('switch', '-q', '-c', 'other', 'main');
  commit('b.txt', 'b\n', 'add b');
  git('switch', '-q', 'main');
  await call(hub, 'POST', '/api/crs', { title: 'B', description: 'D', base: 'main', head: 'other' });
  await call(hub, 'POST', '/cr/001/api/comments', comment);

  assert.match((await (await call(hub, 'GET', '/cr/002/api/diff')).json()).patch, /b\.txt/);
  assert.equal((await (await call(hub, 'GET', '/cr/002/api/comments')).json()).length, 0);

  for (const url of ['/cr/003/', '/cr/abc/', '/cr/../etc/passwd', '/index.html', '/api/diff']) {
    assert.equal((await call(hub, 'GET', url)).status, 404, url);
  }
  assert.equal((await call(hub, 'GET', '/favicon.ico')).status, 204);
});

test('over real HTTP: 127.0.0.1 only, bodies work, a taken port is refused', { skip }, async () => {
  const hub = await hubWithCr();
  const server = await listen(hub, { port: 0 });
  try {
    const { address, port } = server.address();
    assert.equal(address, '127.0.0.1');
    const base = `http://127.0.0.1:${port}`;

    const res = await fetch(`${base}/cr/001/api/comments`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(comment),
    });
    assert.equal(res.status, 201);
    assert.equal((await (await fetch(`${base}/cr/001/api/comments`)).json()).length, 1);

    const big = await fetch(`${base}/cr/001/api/comments`, { method: 'POST', body: 'x'.repeat(2 * 1024 * 1024) });
    assert.equal(big.status, 413);

    await assert.rejects(listen(hub, { port }), { code: 'EADDRINUSE' });
  } finally {
    server.close();
  }
});

test('replies record who wrote them; the agent is the default', { skip }, async () => {
  const hub = await hubWithCr();
  const { id } = await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json();
  await call(hub, 'POST', `/cr/001/api/comments/${id}/replies`, { body: 'agent answer' });
  await call(hub, 'POST', `/cr/001/api/comments/${id}/replies`, { body: 'owner follow-up', author: 'user' });
  const bad = await call(hub, 'POST', `/cr/001/api/comments/${id}/replies`, { body: 'x', author: 'someone' });
  assert.equal(bad.status, 400);

  const [saved] = JSON.parse(fs.readFileSync(path.join(repo, DATA_DIR, 'crs/001/comments.json'), 'utf8'));
  assert.deepEqual(saved.replies.map((r) => [r.author, r.body]), [['agent', 'agent answer'], ['user', 'owner follow-up']]);
});

test('comments can be resolved and reopened; other statuses are refused', { skip }, async () => {
  const hub = await hubWithCr();
  const { id } = await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json();
  const statusOf = async () => (await (await call(hub, 'GET', '/cr/001/api/comments')).json())[0].status;

  assert.equal((await call(hub, 'PUT', `/cr/001/api/comments/${id}`, { status: 'resolved' })).status, 200);
  assert.equal(await statusOf(), 'resolved');
  assert.equal((await call(hub, 'PUT', `/cr/001/api/comments/${id}`, { status: 'open' })).status, 200);
  assert.equal(await statusOf(), 'open');
  assert.equal((await call(hub, 'PUT', `/cr/001/api/comments/${id}`, { status: 'done' })).status, 400);
  assert.equal(await statusOf(), 'open');
});

test('each CR serves its own description for the page', { skip }, async () => {
  const hub = await hubWithCr();
  const res = await call(hub, 'GET', '/cr/001/api/description');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/markdown/);
  assert.equal(await res.text(), 'D');
  assert.equal((await call(hub, 'GET', '/cr/002/api/description')).status, 404);
});

test('revisions: views, changes since, read-only older revision, notes in the description', { skip }, async () => {
  const hub = await hubWithCr();
  assert.doesNotMatch(await (await call(hub, 'GET', '/cr/001/api/description')).text(), /## Revisions/);

  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nthree\n', 'review fix');
  git('switch', '-q', 'main');
  await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature', note: 'Round 1: added three' });

  const views = await (await call(hub, 'GET', '/cr/001/api/views')).json();
  assert.deepEqual(views.map((v) => [v.label, v.href, v.current, v.comments]), [
    ['Revision 2 (latest)', '/cr/001/', true, true],
    ['Changes since revision 1', '/cr/001/since/1/', false, true],
    ['Revision 1', '/cr/001/rev/1/', false, false],
  ]);
  assert.equal((await (await call(hub, 'GET', '/cr/001/since/1/api/views')).json()).find((v) => v.current).href, '/cr/001/since/1/');

  const since = (await (await call(hub, 'GET', '/cr/001/since/1/api/diff')).json()).patch;
  assert.match(since, /\+three/);
  assert.doesNotMatch(since, /\+two/);
  const old = (await (await call(hub, 'GET', '/cr/001/rev/1/api/diff')).json()).patch;
  assert.match(old, /\+two/);
  assert.doesNotMatch(old, /three/);

  await call(hub, 'POST', '/cr/001/since/1/api/comments', comment);
  assert.equal((await (await call(hub, 'GET', '/cr/001/api/comments')).json()).length, 1);
  assert.equal((await (await call(hub, 'GET', '/cr/001/rev/1/api/comments')).json()).length, 0);
  const refused = await call(hub, 'POST', '/cr/001/rev/1/api/comments', comment);
  assert.equal(refused.status, 403);
  assert.match((await refused.json()).error, /read-only/);
  assert.equal((await (await call(hub, 'GET', '/cr/001/api/comments')).json()).length, 1);

  assert.match(await (await call(hub, 'GET', '/cr/001/rev/1/api/description')).text(), /## Revisions[\s\S]*\| 2 \| `[0-9a-f]{7}` \| .* \| Round 1: added three \|/);
  assert.equal((await call(hub, 'GET', '/cr/001/rev/1')).headers.get('location'), '/cr/001/rev/1/');
  for (const url of ['/cr/001/rev/2/', '/cr/001/since/2/', '/cr/001/rev/9/']) {
    assert.equal((await call(hub, 'GET', url)).status, 404, url);
  }
});

test('home page, and decisions on the CR page: pinned to the revision, same-origin only', { skip }, async () => {
  const hub = await hubWithCr();
  const page = await call(hub, 'GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const script = (await page.text()).match(/src="\.?(\/assets\/[^"]+\.js)"/)[1];
  const asset = await call(hub, 'GET', script);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type'), /javascript/);
  for (const url of ['/assets/../lib/hub.js', '/assets/missing.js', '/assets/x.txt']) {
    assert.equal((await call(hub, 'GET', url)).status, 404, url);
  }
  assert.deepEqual(await (await call(hub, 'GET', '/api/info')).json(), { repo: path.basename(repo) });

  const decide = (body, headers = { origin: 'http://127.0.0.1', host: '127.0.0.1' }, view = '') =>
    hub(new Request(`http://127.0.0.1/cr/001/${view}api/review`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
    }));
  const review = async (view = '') => (await call(hub, 'GET', `/cr/001/${view}api/review`)).json();
  const state = async () => (await (await call(hub, 'GET', '/api/crs/001')).json()).review;

  assert.deepEqual(await review(), { state: 'pending', latest: 1, decision: null, canDecide: true, home: '/' });
  assert.equal((await decide({ decision: 'approved', revision: 1 }, {})).status, 403);
  assert.equal((await decide({ decision: 'approved', revision: 1 }, { origin: 'http://evil.example', host: '127.0.0.1' })).status, 403);
  assert.equal((await decide({ decision: 'maybe', revision: 1 })).status, 400);
  assert.equal((await decide({ decision: 'approved', revision: 1 })).status, 200);
  assert.equal(await state(), 'approved');

  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nthree\n', 'review fix');
  git('switch', '-q', 'main');
  await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' });
  assert.equal(await state(), 'stale');
  assert.equal((await review('rev/1/')).canDecide, false);
  assert.equal((await decide({ decision: 'approved', revision: 2 }, undefined, 'rev/1/')).status, 403);
  assert.equal((await decide({ decision: 'approved', revision: 1 })).status, 409);
  assert.equal((await decide({ decision: 'changes', revision: 2 }, undefined, 'since/1/')).status, 200);
  assert.equal(await state(), 'changes');

  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nthree\nfour\n', 'second fix');
  git('switch', '-q', 'main');
  await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' });
  assert.equal(await state(), 'pending');
  assert.equal((await decide({ decision: 'changes', revision: 3 })).status, 200);
  assert.equal((await decide({ decision: 'clear' })).status, 200);
  assert.equal(await state(), 'pending');
  assert.equal((await call(hub, 'POST', '/api/crs/001/decision', {})).status, 404);
});

test('events: cursor, filters, waiting, and what each action records', { skip }, async () => {
  const seen = [];
  const hub = await createHub({ repo, onEvent: (e) => seen.push(e.type) });
  const events = async (query) => (await call(hub, 'GET', `/api/events?${query}`)).json();

  assert.deepEqual(await events(''), { cursor: 0, events: [] });
  await call(hub, 'POST', '/api/crs', { title: 'T', description: 'D', base: 'main', head: 'feature' });
  const { cursor: start } = await events('');
  assert.equal(start, 1);

  const added = await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json();
  await call(hub, 'POST', `/cr/001/api/comments/${added.id}/replies`, { body: 'because', author: 'agent' });
  await call(hub, 'POST', `/cr/001/api/comments/${added.id}/replies`, { body: 'ok', author: 'user' });
  await call(hub, 'PUT', `/cr/001/api/comments/${added.id}`, { status: 'resolved' });
  const decide = (body) => hub(new Request('http://127.0.0.1/cr/001/api/review', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', host: '127.0.0.1' },
    body: JSON.stringify(body),
  }));
  await decide({ decision: 'approved', revision: 1 });

  const all = await events('after=0');
  assert.deepEqual(all.events.map((e) => [e.seq, e.type, e.by, e.cr]), [
    [1, 'cr.created', 'agent', '001'],
    [2, 'comment.added', 'user', '001'],
    [3, 'comment.replied', 'agent', '001'],
    [4, 'comment.replied', 'user', '001'],
    [5, 'comment.resolved', 'user', '001'],
    [6, 'decision', 'user', '001'],
  ]);
  assert.equal(all.cursor, 6);
  assert.deepEqual(seen, all.events.map((e) => e.type));
  assert.equal(all.events[1].body, 'why?');
  assert.equal(all.events[5].decision, 'approved');

  const mine = await events(`after=${start}&by=user`);
  assert.deepEqual(mine.events.map((e) => e.seq), [2, 4, 5, 6]);
  assert.equal(mine.cursor, 6);
  assert.deepEqual((await events('after=0&cr=002')).events, []);

  // Waiting: nothing new returns after the wait, with the same cursor ...
  const t0 = Date.now();
  assert.deepEqual(await events('after=6&wait=1'), { cursor: 6, events: [] });
  assert.ok(Date.now() - t0 >= 900);
  // ... and an event during the wait returns at once. The agent's own events don't wake by=user.
  const waiting = events('after=6&wait=30&by=user');
  await call(hub, 'POST', `/cr/001/api/comments/${added.id}/replies`, { body: 'noted', author: 'agent' });
  await call(hub, 'PUT', `/cr/001/api/comments/${added.id}`, { status: 'open' });
  const woke = await waiting;
  assert.deepEqual(woke.events.map((e) => e.type), ['comment.reopened']);
  assert.equal(woke.cursor, 8);

  for (const q of ['after=-1', 'after=x', 'after=0&wait=61', 'after=0&by=bot', 'after=0&cr=1']) {
    assert.equal((await call(hub, 'GET', `/api/events?${q}`)).status, 400, q);
  }

  // The log survives a new hub.
  const again = await createHub({ repo });
  assert.equal((await (await call(again, 'GET', '/api/events')).json()).cursor, 8);
});

test('bin/wait.js prints the owner\'s events and the next cursor', { skip }, async () => {
  const hub = await hubWithCr();
  const server = await listen(hub, { port: 0 });
  const url = `http://127.0.0.1:${server.address().port}`;
  const run = (...args) => new Promise((resolve) => {
    const child = spawn(process.execPath, [new URL('../bin/wait.js', import.meta.url).pathname, '--hub', url, ...args]);
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => resolve({ code, out }));
  });
  try {
    const timedOut = await run('--timeout', '1');
    assert.equal(timedOut.code, 2);
    assert.match(timedOut.out, /nothing yet\ncursor 1\n$/);

    const waiting = run('--after', '1');
    await new Promise((r) => setTimeout(r, 300));
    await call(hub, 'POST', '/cr/001/api/comments', comment);
    const got = await waiting;
    assert.equal(got.code, 0);
    assert.match(got.out, /^CR-001: owner commented on a\.txt:2 \[thread [\w-]+\]: why\?\ncursor 2\n$/);

    const json = await run('--after', '0', '--all', '--json');
    assert.deepEqual(JSON.parse(json.out).events.map((e) => e.type), ['cr.created', 'comment.added']);

    const bad = await run('--hub', 'http://127.0.0.1:1', '--timeout', '1');
    assert.equal(bad.code, 1);
  } finally {
    server.close();
  }
});

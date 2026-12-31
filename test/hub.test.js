import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { createHub } from '../lib/hub.js';
import { listen } from '../lib/http.js';
import { carry } from '../lib/places.js';
import { DATA_DIR, REF_PREFIX } from '../lib/name.js';

// Page settings are saved under HOME: keep them away from the real ones.
process.env.HOME = process.env.USERPROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'crdesk-home-'));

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
  repo = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-')));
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

// The repo's prefix on the hub (/r/<folder name>); paths for one repo get it added.
const base = () => `/r/${path.basename(repo)}`;
const at = (url) => (/^\/(api\/crs|cr\/)/.test(url) ? base() + url : url);

const call = (hub, method, url, body) =>
  hub(new Request(`http://127.0.0.1${at(url)}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));

async function hubWithCr() {
  const hub = await createHub({ repos: [repo] });
  const res = await call(hub, 'POST', '/api/crs', { title: 'T', description: 'D', base: 'main', head: 'feature' });
  assert.equal(res.status, 201);
  return hub;
}

const comment = { filePath: 'a.txt', side: 'additions', lineNumber: 2, lineContent: 'two', body: 'why?' };
// A comment for the agent, so Request changes has something to send.
const ask = (hub, id = '001') => call(hub, 'POST', `/cr/${id}/api/comments`, comment);

test('a CR is served under /cr/NNN/: its diff and the page; its assets come from /assets/', { skip }, async () => {
  const hub = await hubWithCr();

  const diff = await (await call(hub, 'GET', '/cr/001/api/diff')).json();
  assert.equal(diff.patch, git('diff', '--no-ext-diff', '--no-color', 'main', 'feature') + '\n');

  const redirect = await call(hub, 'GET', '/cr/001');
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), `${base()}/cr/001/`);

  const page = await (await call(hub, 'GET', '/cr/001/')).text();
  assert.match(page, /<title>crdesk<\/title>/);
  const script = page.match(/src="(\/assets\/index-[^"]+\.js)"/)[1];
  const asset = await call(hub, 'GET', script);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type'), /javascript/);
  assert.match(asset.headers.get('cache-control'), /immutable/);
});

test("a CR's images, Markdown and HTML come from its commits; nothing else in the diff is served", { skip }, async () => {
  // A PNG header and two SVGs that differ, so git calls them changed binary files and text files.
  const png = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), Buffer.from([n])]);
  fs.writeFileSync(path.join(repo, 'pic.png'), png(1));
  fs.writeFileSync(path.join(repo, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>\n');
  fs.writeFileSync(path.join(repo, 'secret.png'), png(9));
  git('add', 'pic.png', 'icon.svg', 'secret.png');
  commit('a.txt', 'one\n', 'images');
  git('switch', '-q', '-c', 'pics');
  fs.writeFileSync(path.join(repo, 'pic.png'), png(2));
  fs.writeFileSync(path.join(repo, 'page.html'), '<script>alert(1)</script>\n');
  fs.writeFileSync(path.join(repo, 'notes.md'), '# Notes\n');
  fs.writeFileSync(path.join(repo, 'tool.js'), 'run()\n');
  fs.writeFileSync(path.join(repo, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>\n');
  git('add', 'pic.png', 'page.html', 'notes.md', 'tool.js', 'icon.svg');
  commit('a.txt', 'one\ntwo\n', 'change them');
  git('switch', '-q', 'main');
  const hub = await createHub({ repos: [repo] });
  assert.equal((await call(hub, 'POST', '/api/crs', { title: 'T', description: 'D', base: 'main', head: 'pics' })).status, 201);
  const get = (file, version) => call(hub, 'GET', `/cr/001/api/file-content?path=${encodeURIComponent(file)}&version=${version}`);

  // main is checked out, where pic.png is the old version; the CR's head has the new one.
  const bytes = async (version) => Buffer.from(await (await get('pic.png', version)).arrayBuffer()).at(-1);
  assert.equal(await bytes('old'), 1);
  assert.equal(await bytes('new'), 2);
  fs.writeFileSync(path.join(repo, 'pic.png'), png(7));
  assert.equal(await bytes('new'), 2);

  // An SVG opened on its own can't run its script on the hub's origin.
  const svg = await get('icon.svg', 'new');
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');
  assert.equal(svg.headers.get('x-content-type-options'), 'nosniff');
  assert.match(svg.headers.get('content-security-policy'), /sandbox/);

  // HTML for the sandboxed preview: the same headers, which allow no script and no loads.
  const html = await get('page.html', 'new');
  assert.equal(html.status, 200);
  assert.equal(html.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match(html.headers.get('content-security-policy'), /default-src 'none'.*sandbox/);
  // Markdown as plain text, for the page to render.
  const md = await get('notes.md', 'new');
  assert.equal(md.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(await md.text(), '# Notes\n');
  assert.equal((await get('notes.md', 'old')).status, 404);

  // Not a previewable file, one outside the diff, a file that's ignored or nowhere: 404.
  for (const file of ['tool.js', 'a.txt', 'secret.png', 'missing.png', '../etc/passwd']) {
    assert.equal((await get(file, 'new')).status, 404, file);
  }
  assert.equal((await get('pic.png', 'other')).status, 400);
});

test('the CR list counts open threads', { skip }, async () => {
  const hub = await hubWithCr();
  const list = async () => (await (await call(hub, 'GET', '/api/crs')).json())[0].openThreads;
  assert.equal(await list(), 0);
  const a = await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json();
  await call(hub, 'POST', '/cr/001/api/comments', { ...comment, body: 'and this?' });
  assert.equal(await list(), 2);
  await call(hub, 'PUT', `/cr/001/api/comments/${a.id}`, { status: 'resolved' });
  assert.equal(await list(), 1);
});

test('comments are saved to disk and survive a new hub', { skip }, async () => {
  const hub = await hubWithCr();
  const created = await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json();
  await call(hub, 'POST', `/cr/001/api/comments/${created.id}/replies`, { body: 'because' });

  const file = path.join(repo, DATA_DIR, 'crs/001/comments.json');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8'))[0].id, created.id);

  const again = await createHub({ repos: [repo] });
  const [saved] = await (await call(again, 'GET', '/cr/001/api/comments')).json();
  assert.equal(saved.id, created.id);
  assert.equal(saved.body, 'why?');
  assert.deepEqual(saved.replies.map((r) => r.body), ['because']);

  await call(again, 'PUT', `/cr/001/api/comments/${created.id}`, { status: 'resolved' });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8'))[0].status, 'resolved');
  const lone = await (await call(again, 'POST', '/cr/001/api/comments', comment)).json();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).length, 2);
  await call(again, 'DELETE', `/cr/001/api/comments/${lone.id}`);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).map((c) => c.id), [created.id]);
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

test('comment places follow git across revisions: moved with their line, onto rewritten lines, or outdated', { skip }, async () => {
  const hub = await hubWithCr();
  const add = async (c) => (await (await call(hub, 'POST', '/cr/001/api/comments', c)).json()).id;
  const two = await add(comment);
  const one = await add({ ...comment, lineNumber: 1, lineContent: 'one', body: 'and this?' });
  await new Promise((r) => setTimeout(r, 5)); // the revision comes after the comments

  // revision 2 adds a line above both and rewrites line 1
  git('switch', '-q', 'feature');
  commit('a.txt', 'zero\nONE\ntwo\n', 'review fix');
  git('switch', '-q', 'main');
  assert.equal((await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' })).status, 201);

  const places = await (await call(hub, 'GET', '/cr/001/api/comment-places')).json();
  assert.deepEqual(places[two], { side: 'additions', lineNumber: 3 });
  assert.deepEqual(places[one], { side: 'additions', lineNumber: 2, changed: true });
  assert.equal((await call(hub, 'GET', '/cr/001/rev/1/api/comment-places')).status, 404);
});

test('a line in a rewritten part goes to its most alike replacement; a deleted one has no place', () => {
  // -U0 hunks: [oldStart, oldCount, newStart, newCount, removed lines, added lines]
  const rewrite = [[2, 2, 2, 3, ['const a = 1', 'return a'], ['// sum', 'const a = 2', 'return a + b']]];
  assert.deepEqual(carry(2, rewrite), { line: 3, changed: true });
  assert.deepEqual(carry(3, rewrite), { line: 4, changed: true });
  assert.deepEqual(carry(5, rewrite), { line: 6, changed: false });
  assert.deepEqual(carry(2, [[2, 1, 2, 2, ['????'], ['xyz', 'abc']]]), { line: 2, changed: true });
  assert.equal(carry(3, [[2, 2, 1, 0, ['a', 'b'], []]]), null);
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
  for (const icon of ['/favicon.svg', '/favicon.ico']) {
    const res = await call(hub, 'GET', icon);
    assert.equal(res.status, 200, icon);
    assert.equal(res.headers.get('content-type'), 'image/svg+xml');
  }
});

test('over real HTTP: text is compressed when accepted; assets are cached for good, pages not', { skip }, async () => {
  const hub = await hubWithCr();
  const server = await listen(hub, { port: 0 });
  const get = (url, encoding) => new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${server.address().port}${url}`, { headers: encoding ? { 'accept-encoding': encoding } : {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
  try {
    const page = await get(`${base()}/cr/001/`, 'gzip');
    assert.equal(page.headers['content-encoding'], 'gzip');
    assert.equal(page.headers['cache-control'], 'no-cache');
    const script = zlib.gunzipSync(page.body).toString().match(/src="(\/assets\/index-[^"]+\.js)"/)[1];

    const plain = await get(script);
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.match(plain.headers['cache-control'], /immutable/);
    for (let i = 0; i < 2; i++) { // the second answer comes from the in-memory copy
      const br = await get(script, 'gzip, br');
      assert.equal(br.headers['content-encoding'], 'br');
      assert.equal(br.headers.vary, 'accept-encoding');
      assert.ok(br.body.length < plain.body.length / 2);
      assert.deepEqual(zlib.brotliDecompressSync(br.body), plain.body);
    }

    const json = await get(`${base()}/api/crs/001`, 'br');
    assert.equal(json.headers['content-encoding'], 'br');
    assert.equal(JSON.parse(zlib.brotliDecompressSync(json.body)).id, '001');
  } finally {
    server.close();
  }
});

test('over real HTTP: 127.0.0.1 only, bodies work, a taken port is refused', { skip }, async () => {
  const hub = await hubWithCr();
  const server = await listen(hub, { port: 0 });
  try {
    const { address, port } = server.address();
    assert.equal(address, '127.0.0.1');
    const base = `http://127.0.0.1:${port}/r/${path.basename(repo)}`;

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

test('the owner edits a comment or own reply until the agent replies after it', { skip }, async () => {
  const hub = await hubWithCr();
  const { id } = await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json();
  const edit = (path, body) => call(hub, 'PUT', `/cr/001/api/comments/${id}${path}`, { body });

  const edited = await (await edit('', 'renamed, see below')).json();
  assert.equal(edited.body, 'renamed, see below');
  assert.equal(typeof edited.editedAt, 'number');
  assert.equal((await edit('', '  ')).status, 400);

  const own = (await (await call(hub, 'POST', `/cr/001/api/comments/${id}/replies`, { body: 'also', author: 'user' })).json()).replies[0];
  assert.equal((await (await edit(`/replies/${own.id}`, 'also this')).json()).replies[0].body, 'also this');

  const agent = (await (await call(hub, 'POST', `/cr/001/api/comments/${id}/replies`, { body: 'done' })).json()).replies[1];
  assert.equal((await edit('', 'too late')).status, 409);
  assert.equal((await edit(`/replies/${own.id}`, 'too late')).status, 409);
  assert.equal((await edit(`/replies/${agent.id}`, 'not mine')).status, 409);
  assert.equal((await edit('/replies/nope', 'x')).status, 404);

  const later = (await (await call(hub, 'POST', `/cr/001/api/comments/${id}/replies`, { body: 'thanks', author: 'user' })).json()).replies[2];
  assert.equal((await edit(`/replies/${later.id}`, 'thanks!')).status, 200);
  assert.equal((await call(hub, 'PUT', `/cr/001/api/comments/${id}`, { status: 'resolved' })).status, 200);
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
    ['Revision 2 (latest)', `${base()}/cr/001/`, true, true],
    ['Changes since revision 1', `${base()}/cr/001/since/1/`, false, true],
    ['Revision 1', `${base()}/cr/001/rev/1/`, false, false],
  ]);
  assert.equal((await (await call(hub, 'GET', '/cr/001/since/1/api/views')).json()).find((v) => v.current).href, `${base()}/cr/001/since/1/`);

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

  assert.match(await (await call(hub, 'GET', '/cr/001/rev/1/api/description')).text(), /## Revisions[\s\S]*\| 2 \| `[0-9a-f]{7}` \| \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}, \d\d:\d\d \S+ \| Round 1: added three \|/);
  assert.equal((await call(hub, 'GET', '/cr/001/rev/1')).headers.get('location'), `${base()}/cr/001/rev/1/`);
  for (const url of ['/cr/001/rev/2/', '/cr/001/since/2/', '/cr/001/rev/9/']) {
    assert.equal((await call(hub, 'GET', url)).status, 404, url);
  }
});

test('changes since a revision whose base moved show only what changed in the CR itself', { skip }, async () => {
  const hub = await hubWithCr();
  const base1 = git('rev-parse', 'main');
  commit('b.txt', 'below\n', 'a CR below lands'); // on main: moves the base
  git('switch', '-q', 'feature');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'rebase', '-q', 'main');
  commit('a.txt', 'one\ntwo\nthree\n', 'review fix');
  git('switch', '-q', 'main');
  await call(hub, 'POST', '/api/crs/001/revisions', { base: 'main', head: 'feature', note: 'rebased, added three' });

  const since = (await (await call(hub, 'GET', '/cr/001/since/1/api/diff')).json()).patch;
  assert.match(since, /\+three/);
  assert.doesNotMatch(since, /b\.txt/);
  assert.doesNotMatch(since, /\+two/);
  const replayed = git('rev-parse', `${REF_PREFIX}/001/since-1`);
  assert.equal(git('rev-parse', `${replayed}^`), git('rev-parse', 'main'));
  assert.notEqual(base1, git('rev-parse', 'main'));
});

test('changes since a revision: a file that conflicts on the new base compares the two heads\' versions', { skip }, async () => {
  const hub = await hubWithCr();
  git('switch', '-q', 'feature');
  commit('c.txt', 'c\n', 'the CR also adds c');
  git('switch', '-q', 'main');
  await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature', note: 'adds c' });
  commit('a.txt', 'one\nTWO\n', 'a CR below rewrites the same line');
  commit('b.txt', 'below\n', 'and adds b');
  git('switch', '-q', 'feature');
  git('reset', '-q', '--hard', 'main');
  commit('a.txt', 'one\nTWO\nthree\n', 'redone on the new base');
  commit('c.txt', 'c\n', 'c again');
  git('switch', '-q', 'main');
  await call(hub, 'POST', '/api/crs/001/revisions', { base: 'main', head: 'feature', note: 'redone' });

  const since = (await (await call(hub, 'GET', '/cr/001/since/2/api/diff')).json()).patch;
  assert.match(since, /^diff --git a\/a\.txt/m);
  assert.match(since, /\+TWO/);
  assert.doesNotMatch(since, /b\.txt|c\.txt/);
});

test('the review info names the next CR: stacks bottom up, then by number', { skip }, async () => {
  const hub = await hubWithCr(); // 001: main..feature
  git('switch', '-q', '-c', 'other', 'main');
  commit('b.txt', 'b\n', 'add b');
  git('switch', '-q', '-c', 'above', 'feature');
  commit('a.txt', 'one\ntwo\nthree\n', 'add three');
  git('switch', '-q', 'main');
  await call(hub, 'POST', '/api/crs', { title: 'Other', description: 'D', base: 'main', head: 'other' }); // 002
  await call(hub, 'POST', '/api/crs', { title: 'Above', description: 'D', base: 'feature', head: 'above' }); // 003, on 001

  const next = async (id) => (await (await call(hub, 'GET', `/cr/${id}/api/review`)).json()).next?.id ?? null;
  assert.equal(await next('001'), '003');
  assert.equal(await next('003'), '002');
  assert.equal(await next('002'), null);
  assert.equal((await (await call(hub, 'GET', '/cr/001/api/review')).json()).next.title, 'Above');
});

test('the CR list gives each open CR its place in review order', { skip }, async () => {
  const hub = await hubWithCr(); // 001: main..feature
  git('switch', '-q', '-c', 'other', 'main');
  commit('b.txt', 'b\n', 'add b');
  git('switch', '-q', '-c', 'above', 'feature');
  commit('a.txt', 'one\ntwo\nthree\n', 'add three');
  git('switch', '-q', 'main');
  await call(hub, 'POST', '/api/crs', { title: 'Other', description: 'D', base: 'main', head: 'other' }); // 002
  await call(hub, 'POST', '/api/crs', { title: 'Above', description: 'D', base: 'feature', head: 'above' }); // 003, on 001
  const list = await (await call(hub, 'GET', '/api/crs')).json();
  assert.deepEqual(list.map((cr) => [cr.id, cr.position]), [['001', 0], ['002', 2], ['003', 1]]);
});

test('the owner deletes only unsent comments and replies, and a comment only without replies', { skip }, async () => {
  const hub = await hubWithCr();
  const add = async () => (await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json()).id;
  const reply = async (id, author) => (await (await call(hub, 'POST', `/cr/001/api/comments/${id}/replies`, { body: 'r', author })).json()).replies.at(-1).id;
  const del = (url) => call(hub, 'DELETE', url);

  const lone = await add();
  assert.equal((await del(`/cr/001/api/comments/${lone}`)).status, 200);

  const threaded = await add();
  const mine = await reply(threaded, 'user');
  assert.equal((await del(`/cr/001/api/comments/${threaded}`)).status, 409, 'it has a reply');
  assert.equal((await del(`/cr/001/api/comments/${threaded}/replies/${mine}`)).status, 200);
  assert.equal((await (await call(hub, 'GET', '/cr/001/api/comments')).json())[0].replies.length, 0);
  await call(hub, 'GET', '/cr/001/api/comments'); // the agent reads
  const theirs = await reply(threaded, 'agent');
  assert.equal((await del(`/cr/001/api/comments/${threaded}/replies/${theirs}`)).status, 409, "the agent's reply");

  const sent = await add();
  const decide = (body) => hub(new Request(`http://127.0.0.1${base()}/cr/001/api/review`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', host: '127.0.0.1' }, body: JSON.stringify(body),
  }));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await decide({ decision: 'changes', revision: 1 })).status, 200);
  assert.equal((await del(`/cr/001/api/comments/${sent}`)).status, 409, 'sent with Request changes');
  await new Promise((r) => setTimeout(r, 5));
  const after = await add();
  assert.equal((await del(`/cr/001/api/comments/${after}`)).status, 200, 'added after the send');
  assert.equal((await del('/cr/001/api/comments/nope/replies/x')).status, 404);
});

test('a cancelled CR leaves review until reopened, and its stream says so with its base', { skip }, async () => {
  const hub = await hubWithCr();
  const decide = (decision) => hub(new Request(`http://127.0.0.1${base()}/cr/001/api/review`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', host: '127.0.0.1' }, body: JSON.stringify({ decision, revision: 1 }),
  }));
  await ask(hub);
  assert.equal((await decide('changes')).status, 200);

  const res = await hub(new Request(`http://127.0.0.1${base()}/api/decisions`));
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  assert.equal((await call(hub, 'POST', '/api/crs/001/cancel')).status, 200);
  let text = '';
  while (!text.includes('data: ')) text += (await reader.read()).value;
  reader.cancel();
  assert.deepEqual(JSON.parse(text.slice(text.indexOf('data: ') + 6).split('\n')[0]), { cr: '001', state: 'cancelled', revision: 1, sent: false, base: git('rev-parse', 'main') });

  const cr = await (await call(hub, 'GET', '/api/crs/001')).json();
  assert.equal(cr.status, 'cancelled');
  assert.match(cr.cancelledAt, /^\d{4}-/);
  const review = await (await call(hub, 'GET', '/cr/001/api/review')).json();
  assert.equal(review.canDecide, false);
  assert.equal(review.cancelled, cr.cancelledAt);
  assert.equal((await decide('approved')).status, 409);
  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nthree\n', 'more');
  git('switch', '-q', 'main');
  assert.equal((await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' })).status, 409);
  assert.equal((await call(hub, 'POST', '/api/crs/001/shipped')).status, 409);
  assert.equal((await call(hub, 'POST', '/api/crs/001/cancel')).status, 200, 'cancelling again changes nothing');

  const reopened = await (await call(hub, 'POST', '/api/crs/001/reopen')).json();
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.review, 'changes', 'back in the state it had');
  assert.equal(reopened.cancelledAt, undefined);
  await call(hub, 'GET', '/cr/001/api/comments'); // the agent reads what was sent
  assert.equal((await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' })).status, 201);
});

test('with ?agent=, the repo stream sends only that session\'s CRs and unclaimed ones', { skip }, async () => {
  const hub = await hubWithCr(); // CR 001, made without X-Crdesk-Agent
  git('switch', '-q', '-c', 'other', 'main');
  commit('b.txt', 'b\n', 'add b');
  git('switch', '-q', 'main');
  const created = await hub(new Request(`http://127.0.0.1${base()}/api/crs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-crdesk-agent': 'session-a' },
    body: JSON.stringify({ title: 'B', description: 'D', base: 'main', head: 'other' }),
  }));
  assert.equal(created.status, 201);
  assert.equal((await (await call(hub, 'GET', '/api/crs/002')).json()).agent, 'session-a');

  const decide = (cr, decision) => hub(new Request(`http://127.0.0.1${base()}/cr/${cr}/api/review`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', host: '127.0.0.1' },
    body: JSON.stringify({ decision, revision: 1 }),
  }));
  const open = async (agent) => {
    const res = await hub(new Request(`http://127.0.0.1${base()}/api/decisions?agent=${agent}`));
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    return {
      next: async () => {
        while (!text.includes('data: ')) text += (await reader.read()).value;
        const at = text.indexOf('data: ');
        const line = text.slice(at + 6).split('\n')[0];
        text = text.slice(at + 6 + line.length);
        return JSON.parse(line).cr;
      },
      close: () => reader.cancel(),
    };
  };
  const a = await open('session-a');
  const b = await open('session-b');
  assert.equal((await decide('002', 'approved')).status, 200); // session-a's CR: only a hears it
  await ask(hub, '001');
  assert.equal((await decide('001', 'changes')).status, 200); // no session's CR: both hear it
  assert.deepEqual([await a.next(), await a.next()], ['002', '001']);
  assert.equal(await b.next(), '001');
  await a.close();
  await b.close();
});

test('decisions on every CR of a repo: one stream, from now on', { skip }, async () => {
  const hub = await hubWithCr();
  const decide = (decision) => hub(new Request(`http://127.0.0.1${base()}/cr/001/api/review`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', host: '127.0.0.1' },
    body: JSON.stringify({ decision, revision: 1 }),
  }));
  await ask(hub);
  assert.equal((await decide('changes')).status, 200);
  // Opened after "changes": that one isn't repeated, only what happens next.
  const res = await hub(new Request(`http://127.0.0.1${base()}/api/decisions`));
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const events = [];
  const next = async () => {
    let text = '';
    while (!text.includes('data: ')) text += (await reader.read()).value;
    return JSON.parse(text.slice(text.indexOf('data: ') + 6).split('\n')[0]);
  };
  assert.equal((await decide('approved')).status, 200);
  events.push(await next());
  assert.deepEqual(events, [{ cr: '001', state: 'approved', revision: 1, sent: false }]);
  await reader.cancel();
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
  assert.deepEqual(await (await call(hub, 'GET', '/api/repos')).json(), [{ key: path.basename(repo), path: repo, url: `${base()}/` }]);
  assert.equal((await call(hub, 'PUT', '/api/settings', { tourHomeSeen: true })).status, 200);
  assert.equal((await (await call(hub, 'GET', '/api/settings')).json()).tourHomeSeen, true);
  assert.equal((await (await call(hub, 'GET', '/cr/001/api/settings')).json()).tourHomeSeen, true, 'shared with the CR pages');

  const decide = (body, headers = { origin: 'http://127.0.0.1', host: '127.0.0.1' }, view = '') =>
    hub(new Request(`http://127.0.0.1${base()}/cr/001/${view}api/review`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
    }));
  const review = async (view = '') => (await call(hub, 'GET', `/cr/001/${view}api/review`)).json();
  const state = async () => (await (await call(hub, 'GET', '/api/crs/001')).json()).review;

  assert.deepEqual(await review(), { cr: '001', title: 'T', branch: 'feature', state: 'pending', latest: 1, decision: null, shipped: null, sentAt: null, threadSentAt: {}, canDecide: true, cancelled: null, home: '/', next: null, preview: null });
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
  assert.equal((await decide({ decision: 'changes', revision: 2 }, undefined, 'since/1/')).status, 409, 'nothing for the agent yet');
  await ask(hub);
  assert.equal((await decide({ decision: 'changes', revision: 2 }, undefined, 'since/1/')).status, 200);
  assert.equal(await state(), 'changes');

  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nthree\nfour\n', 'second fix');
  git('switch', '-q', 'main');
  await call(hub, 'GET', '/cr/001/api/comments'); // the agent reads what was sent
  await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' });
  assert.equal(await state(), 'pending');
  assert.equal((await decide({ decision: 'changes', revision: 3 })).status, 200);
  assert.equal((await decide({ decision: 'clear' })).status, 200);
  assert.equal(await state(), 'pending');
  assert.equal((await call(hub, 'POST', '/api/crs/001/decision', {})).status, 404);
});

test('ready: back to review after replies only, never over an approval', { skip }, async () => {
  const hub = await hubWithCr();
  const ready = () => call(hub, 'POST', '/api/crs/001/ready');
  const state = async () => (await (await call(hub, 'GET', '/api/crs/001')).json()).review;
  const decide = (decision) => hub(new Request(`http://127.0.0.1${base()}/cr/001/api/review`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', host: '127.0.0.1' },
    body: JSON.stringify({ decision, revision: 1 }),
  }));
  const added = await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json();

  // Nothing to do while pending.
  assert.equal((await ready()).status, 200);
  assert.equal(await state(), 'pending');

  // Changes requested: refused until the agent has replied since.
  await call(hub, 'POST', `/cr/001/api/comments/${added.id}/replies`, { body: 'old answer', author: 'agent' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await decide('changes')).status, 409, 'the agent answered last: nothing to act on');
  await ask(hub);
  assert.equal((await decide('changes')).status, 200);
  await call(hub, 'POST', `/cr/001/api/comments/${added.id}/replies`, { body: 'owner again', author: 'user' });
  assert.equal((await ready()).status, 409);
  assert.equal(await state(), 'changes');
  // The owner's comment was sent with "changes"; the agent has to read the comments first, before
  // replying as before "ready".
  const answer = () => call(hub, 'POST', `/cr/001/api/comments/${added.id}/replies`, { body: 'answered', author: 'agent' });
  assert.equal((await answer()).status, 409);
  assert.equal((await ready()).status, 409);
  await call(hub, 'GET', '/cr/001/api/comments');
  assert.equal((await ready()).status, 409, 'read, but not answered yet');
  assert.ok((await answer()).ok);
  const res = await ready();
  assert.equal(res.status, 200);
  assert.equal((await res.json()).review, 'pending');

  // An approval made before the agent says ready stays.
  await decide('approved');
  assert.equal((await ready()).status, 200);
  assert.equal(await state(), 'approved');

  assert.equal((await call(hub, 'GET', '/api/crs/001/ready')).status, 405);
  assert.equal((await call(hub, 'POST', '/api/crs/009/ready')).status, 404);
});

test('Send to agent: only while changes are requested; unread sent comments block a revision', { skip }, async () => {
  const hub = await hubWithCr();
  const decide = (decision) => hub(new Request(`http://127.0.0.1${base()}/cr/001/api/review`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', host: '127.0.0.1' },
    body: JSON.stringify({ decision, revision: 1 }),
  }));
  const cr = async () => (await call(hub, 'GET', '/api/crs/001')).json();
  const added = await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json();

  // Nothing to send to while pending.
  assert.equal((await decide('send')).status, 409);

  await decide('changes');
  const first = await cr();
  assert.ok(first.sentAt);
  assert.equal(first.agentReadAt, undefined);

  // The agent reads the comments (no X-Review-Page); the page reading them doesn't count.
  await hub(new Request(`http://127.0.0.1${base()}/cr/001/api/comments`, { headers: { 'x-review-page': '1' } }));
  assert.equal((await cr()).agentReadAt, undefined);
  await call(hub, 'GET', '/cr/001/api/comments');
  assert.ok((await cr()).agentReadAt);

  // A new owner reply isn't sent yet, so it doesn't block a revision; once sent, it does until read.
  await new Promise((r) => setTimeout(r, 5));
  await call(hub, 'POST', `/cr/001/api/comments/${added.id}/replies`, { body: 'one more thing', author: 'user' });
  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nthree\n', 'fix');
  git('switch', '-q', 'main');
  await new Promise((r) => setTimeout(r, 5));
  const send = await decide('send');
  assert.equal(send.status, 200);
  const sent = await cr();
  assert.equal(sent.review, 'changes');
  assert.equal(sent.decision.sent, true);
  assert.ok(Date.parse(sent.sentAt) > Date.parse(first.sentAt));
  assert.equal((await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' })).status, 409);
  // A reply from the agent waits too (with or without an author); the owner's own replies don't.
  const reply = (body) => call(hub, 'POST', `/cr/001/api/comments/${added.id}/replies`, body);
  assert.equal((await reply({ body: 'done', author: 'agent' })).status, 409);
  assert.equal((await reply({ body: 'done' })).status, 409);
  assert.ok((await reply({ body: 'and this', author: 'user' })).ok);
  await call(hub, 'GET', '/cr/001/api/comments');
  assert.ok((await reply({ body: 'done', author: 'agent' })).ok);
  assert.equal((await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' })).status, 201);
});

test('Send on one thread: sends only that thread and requests changes', { skip }, async () => {
  const hub = await hubWithCr();
  const decide = (decision, extra = {}) => hub(new Request(`http://127.0.0.1${base()}/cr/001/api/review`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', host: '127.0.0.1' },
    body: JSON.stringify({ decision, revision: 1, ...extra }),
  }));
  const cr = async () => (await call(hub, 'GET', '/api/crs/001')).json();
  const first = await (await call(hub, 'POST', '/cr/001/api/comments', comment)).json();
  const second = await (await call(hub, 'POST', '/cr/001/api/comments', { ...comment, lineNumber: 1, lineContent: 'one', body: 'and this?' })).json();

  assert.equal((await decide('thread')).status, 400, 'no comment given');
  assert.equal((await decide('thread', { comment: 'nope' })).status, 409);
  await new Promise((r) => setTimeout(r, 5));
  const res = await decide('thread', { comment: first.id });
  assert.equal(res.status, 200);
  assert.ok((await res.json()).threadSentAt[first.id]);
  const after = await cr();
  assert.equal(after.review, 'changes');
  assert.deepEqual(after.decision.thread, { id: first.id, where: 'a.txt:2' });
  assert.equal(after.sentAt, undefined, 'the other thread stays unsent');
  assert.deepEqual(Object.keys(after.threadSentAt), [first.id]);
  // nothing new in it to send again; the other thread can still go
  assert.equal((await decide('thread', { comment: first.id })).status, 409);

  // the sent thread blocks a revision until the agent reads it; the unsent one doesn't
  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nfour\n', 'fix');
  git('switch', '-q', 'main');
  assert.equal((await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' })).status, 409);
  await call(hub, 'GET', '/cr/001/api/comments');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await decide('thread', { comment: second.id })).status, 200);
  assert.deepEqual(Object.keys((await cr()).threadSentAt).sort(), [first.id, second.id].sort());
  await call(hub, 'GET', '/cr/001/api/comments');
  assert.equal((await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' })).status, 201);
});

test('the CR chat: the owner writes from the page, the agent only answers, watch hears it', { skip }, async () => {
  const hub = await hubWithCr();
  const page = (body) => hub(new Request(`http://127.0.0.1${base()}/cr/001/api/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', host: '127.0.0.1' },
    body: JSON.stringify({ body, author: 'user' }),
  }));
  const agent = (body) => call(hub, 'POST', '/cr/001/api/chat', { body, author: 'agent' });

  assert.deepEqual(await (await call(hub, 'GET', '/cr/001/api/chat')).json(), []);
  assert.equal((await agent('hello')).status, 409, 'nothing to answer yet');
  assert.equal((await call(hub, 'POST', '/cr/001/api/chat', { body: 'hi', author: 'user' })).status, 403, 'not from the page');
  assert.equal((await page('  ')).status, 400);

  const stream = await hub(new Request(`http://127.0.0.1${base()}/api/decisions`));
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  assert.equal((await page('why a new file?')).status, 201);
  let text = '';
  while (!text.includes('data: ')) text += (await reader.read()).value;
  reader.cancel();
  assert.deepEqual(JSON.parse(text.slice(text.indexOf('data: ') + 6).split('\n')[0]), { cr: '001', state: 'chat', revision: 1, sent: false });

  assert.equal((await agent('to keep comments apart')).status, 201);
  assert.equal((await agent('and one more')).status, 409, 'one answer per owner message');
  const chat = await (await call(hub, 'GET', '/cr/001/api/chat')).json();
  assert.deepEqual(chat.map((m) => [m.author, m.body]), [['user', 'why a new file?'], ['agent', 'to keep comments apart']]);
  assert.equal((await (await call(hub, 'GET', '/api/crs/001')).json()).review, 'pending', 'the chat leaves the review state alone');
});

test('wait exits as soon as the owner decides: 10 approved, 11 changes requested', { skip }, async () => {
  const hub = await hubWithCr();
  git('switch', '-q', '-c', 'second');
  commit('b.txt', 'b\n', 'second change');
  git('switch', '-q', 'main');
  assert.equal((await call(hub, 'POST', '/api/crs', { title: 'T2', description: 'D', base: 'main', head: 'second' })).status, 201);
  const server = await listen(hub, { port: 0 });
  const port = String(server.address().port);
  const run = (...args) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('../bin/main.js', import.meta.url)), 'wait', '--port', port, '--repo', repo, ...args]);
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    return new Promise((resolve) => child.on('close', (code) => resolve({ code, out })));
  };
  const decide = (decision, id = '001') => hub(new Request(`http://127.0.0.1${base()}/cr/${id}/api/review`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', host: '127.0.0.1' },
    body: JSON.stringify({ decision, revision: 1 }),
  }));
  const settle = () => new Promise((r) => setTimeout(r, 300));
  try {
    // Two agents, two CRs: each hears only its own.
    const first = run('--cr', '001');
    const second = run('--cr', '002');
    await settle();
    const t0 = Date.now();
    await decide('approved', '001');
    assert.deepEqual(await first, { code: 10, out: 'CR-001 approved (revision 1)\n' });
    assert.ok(Date.now() - t0 < 1000);
    await settle();
    await ask(hub, '001');
    await ask(hub, '002');
    await decide('changes', '002');
    assert.deepEqual(await second, { code: 11, out: 'CR-002 changes requested (revision 1)\n' });

    // Undo isn't a decision to wake on; an existing decision returns at once.
    await decide('clear', '001');
    const waiting = run('--cr', '001');
    await settle();
    await decide('clear', '001');
    await decide('changes', '001');
    assert.deepEqual(await waiting, { code: 11, out: 'CR-001 changes requested (revision 1)\n' });
    assert.deepEqual(await run('--cr', '001'), { code: 11, out: 'CR-001 changes requested (revision 1)\n' });

    assert.equal((await run()).code, 1);
    assert.equal((await run('--cr', 'x')).code, 1);
    assert.match((await run('--cr', '009')).out, /404/);

    // A stopped hub ends a waiter with an error.
    await decide('clear', '002');
    const orphan = run('--cr', '002');
    await settle();
    server.closeAllConnections();
    server.close();
    assert.equal((await orphan).code, 1);
    assert.equal((await run('--cr', '001', '--port', '1')).code, 1);
  } finally {
    server.close();
  }
});

test('one hub, several repos: each under /r/<key>, git runs in its own repo', { skip }, async () => {
  const hub = await hubWithCr();
  const other = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-')));
  const twin = path.join(fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-'))), path.basename(repo));
  try {
    for (const dir of [other, twin]) {
      fs.mkdirSync(dir, { recursive: true });
      const g = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
      g('init', '-q', '-b', 'main');
      fs.writeFileSync(path.join(dir, 'z.txt'), 'zero\n');
      g('add', '.');
      g('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'base');
      fs.writeFileSync(path.join(dir, 'z.txt'), 'zero\nother repo\n');
      g('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-am', 'change');
    }
    fs.mkdirSync(path.join(other, 'sub'));

    // Adding: any folder inside the repo; again is a no-op; not a repo is refused; same name gets -2.
    const added = await call(hub, 'POST', '/api/repos', { path: path.join(other, 'sub') });
    assert.equal(added.status, 201);
    const o = await added.json();
    assert.deepEqual(o, { key: path.basename(other), path: other, url: `/r/${path.basename(other)}/` });
    assert.equal((await call(hub, 'POST', '/api/repos', { path: other })).status, 200);
    assert.equal((await call(hub, 'POST', '/api/repos', { path: os.tmpdir() })).status, 400);
    const t = await (await call(hub, 'POST', '/api/repos', { path: twin })).json();
    assert.equal(t.key, `${path.basename(repo)}-2`);
    assert.equal((await (await call(hub, 'GET', '/api/repos')).json()).length, 3);

    // Same CR number in two repos, each with its own diff and data.
    const created = await call(hub, 'POST', `${o.url}api/crs`, { title: 'O', description: 'D', base: 'main~1', head: 'main' });
    assert.equal((await created.json()).id, '001');
    const diff = async (url) => (await (await call(hub, 'GET', `${url}cr/001/api/diff`)).json()).patch;
    assert.match(await diff(o.url), /\+other repo/);
    assert.match(await diff(`${base()}/`), /\+two/);
    assert.doesNotMatch(await diff(`${base()}/`), /other repo/);
    assert.ok(fs.existsSync(path.join(other, DATA_DIR, 'crs', '001', 'cr.json')));

    assert.equal((await call(hub, 'GET', '/r/nope/cr/001/')).status, 404);
    assert.equal((await call(hub, 'GET', `${o.url.slice(0, -1)}`)).headers.get('location'), o.url);
  } finally {
    fs.rmSync(other, { recursive: true, force: true });
    fs.rmSync(path.dirname(twin), { recursive: true, force: true });
  }
});

test('walkthrough: sent with the CR, coverage check, replaced, shown on the latest view only', { skip }, async () => {
  git('switch', '-q', '-c', 'walk', 'main');
  fs.writeFileSync(path.join(repo, 'b.txt'), 'alpha\nbeta\n');
  git('add', 'b.txt');
  commit('a.txt', 'one\ntwo\nthree\n', 'two files');
  git('switch', '-q', 'main');
  const hub = await createHub({ repos: [repo] });
  const guide = [
    'Why this change.',
    '## Three comes after two',
    'The story starts in a.txt.',
    '```show', 'file: a.txt', 'from: two', 'to: three', '```',
    '## Other changes',
    '```other', 'file: b.txt', 'note: new file', '```',
  ].join('\n');
  const res = await call(hub, 'POST', '/api/crs', { title: 'T', description: 'D', base: 'main', head: 'walk', guide });
  assert.equal(res.status, 201);
  assert.equal(await (await call(hub, 'GET', '/api/crs/001/guide')).text(), guide);

  const check = async () => (await call(hub, 'GET', '/api/crs/001/guide/check')).json();
  assert.deepEqual(await check(), { revision: 1, steps: 1, other: 1, uncovered: 0, notCovered: [], errors: [] });

  // Leave b.txt out and point a block at text that isn't there.
  const partial = guide.replace(/## Other changes[\s\S]*$/, '## Missing\n```show\nfile: a.txt\nfrom: nowhere\n```\n');
  assert.equal((await call(hub, 'PUT', '/api/crs/001/guide', { guide: partial })).status, 200);
  const c = await check();
  assert.equal(c.uncovered, 2);
  assert.deepEqual(c.notCovered, [{ file: 'b.txt', lines: ['+alpha', '+beta'] }]);
  assert.deepEqual(c.errors, ['"Missing": a.txt: no line containing "nowhere"']);

  // The page gets it on the latest view; older revisions say it covers the latest. The diff, the
  // walkthrough and comment places name the latest revision, so a page left open can tell them apart.
  const page = await call(hub, 'GET', '/cr/001/api/guide');
  assert.equal(await page.text(), partial);
  const revisionOf = async (p) => (await call(hub, 'GET', p)).headers.get('x-crdesk-revision');
  assert.equal(page.headers.get('x-crdesk-revision'), '1');
  assert.equal(await revisionOf('/cr/001/api/diff'), '1');
  assert.equal(await revisionOf('/cr/001/api/comment-places'), '1');
  git('switch', '-q', 'walk');
  commit('a.txt', 'one\ntwo\nthree\nfour\n', 'four');
  git('switch', '-q', 'main');
  await call(hub, 'POST', '/api/crs/001/revisions', { head: 'walk', guide });
  assert.equal((await call(hub, 'GET', '/cr/001/rev/1/api/guide')).status, 404);
  assert.equal(await revisionOf('/cr/001/api/guide'), '2');
  assert.equal(await revisionOf('/cr/001/api/diff'), '2');
  assert.equal((await check()).uncovered, 1); // "four" is new and in no block

  assert.equal((await call(hub, 'PUT', '/api/crs/001/guide', {})).status, 400);
  const other = await hubWithCr2(hub);
  assert.equal((await call(hub, 'GET', `/api/crs/${other}/guide`)).status, 404);
  assert.equal((await call(hub, 'GET', `/api/crs/${other}/guide/check`)).status, 404);
});

async function hubWithCr2(hub) {
  const res = await call(hub, 'POST', '/api/crs', { title: 'No guide', description: 'D', base: 'main', head: 'feature' });
  return (await res.json()).id;
}

test('another site can\'t use the hub: rebinding hosts and cross-site requests get 403', { skip }, async () => {
  const hub = await createHub({ repos: [repo], tailnet: async () => null });
  const res = await call(hub, 'POST', '/api/crs', { title: 'T', description: 'D', base: 'main', head: 'feature' });
  assert.equal(res.status, 201);
  const server = await listen(hub, { port: 0 });
  const port = server.address().port;
  const send = (pathname, method, headers) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path: base() + pathname, method, headers }, (out) => {
      let body = '';
      out.on('data', (d) => { body += d; });
      out.on('end', () => resolve({ status: out.statusCode, body }));
    });
    r.on('error', reject);
    r.end();
  });
  try {
    const rebound = await send('/api/crs', 'GET', { host: `evil.example:${port}` });
    assert.equal(rebound.status, 403);
    assert.match(rebound.body, /unknown host/);
    const shipped = await send('/api/crs/001/cancel', 'POST', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
    assert.equal(shipped.status, 403);
    assert.equal((await (await call(hub, 'GET', '/api/crs/001')).json()).status, 'open');
    // The same call from curl or an agent still works.
    assert.equal((await send('/api/crs/001/cancel', 'POST', {})).status, 200);
  } finally {
    server.close();
  }
});

test('Viewed ticks carry over to a CR\'s new revision; an older revision keeps its own', { skip }, async () => {
  const hub = await hubWithCr();
  const tick = (key, hash) => call(hub, 'PUT', '/cr/001/api/viewed', { filePath: key, viewed: true, contentHash: hash });
  assert.equal((await tick('a.txt', 'h1')).status, 200);
  assert.equal((await tick('guide-step:One', 's1')).status, 200);

  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nthree\n', 'review fix');
  git('switch', '-q', 'main');
  assert.equal((await call(hub, 'POST', '/api/crs/001/revisions', { head: 'feature' })).status, 201);

  // the page decides from each tick's hash whether the file or step changed
  assert.deepEqual(await (await call(hub, 'GET', '/cr/001/api/viewed')).json(), { 'a.txt': 'h1', 'guide-step:One': 's1' });
  assert.deepEqual(await (await call(hub, 'GET', '/cr/001/rev/1/api/viewed')).json(), {});
});

test('a CR\'s preview: the agent registers a port, the page links to it through the preview port', { skip }, async () => {
  const opened = [];
  const closed = [];
  const hub = await createHub({ repos: [repo], preview: { port: 39999, open: (p, owner) => opened.push([p, owner]), close: (owner) => closed.push(owner) } });
  assert.equal((await call(hub, 'POST', '/api/crs', { title: 'T', description: 'D', base: 'main', head: 'feature' })).status, 201);
  const review = async () => (await (await call(hub, 'GET', '/cr/001/api/review')).json()).preview;

  assert.equal(await review(), null);
  assert.equal((await call(hub, 'GET', '/cr/001/preview')).status, 404);
  for (const port of [0, 70000, '5173', 1.5]) assert.equal((await call(hub, 'PUT', '/api/crs/001/preview', { port })).status, 400, String(port));

  assert.equal((await call(hub, 'PUT', '/api/crs/001/preview', { port: 5173 })).status, 200);
  assert.equal(await review(), 5173);
  const go = await call(hub, 'GET', '/cr/001/preview');
  assert.equal(go.status, 302);
  assert.equal(go.headers.get('location'), 'http://127.0.0.1:39999/');
  assert.deepEqual(opened, [[5173, `/r/${path.basename(repo)}/cr/001`]]);
  // the page closes its preview: the hub tells the preview port which CR's it was
  assert.equal((await call(hub, 'POST', '/cr/001/preview/close')).status, 204);
  assert.deepEqual(closed, [`/r/${path.basename(repo)}/cr/001`]);

  assert.equal((await call(hub, 'PUT', '/api/crs/001/preview', { port: null })).status, 200);
  assert.equal(await review(), null);

  // a hub without a preview port has no previews
  const plain = await createHub({ repos: [repo] });
  assert.equal((await call(plain, 'PUT', '/api/crs/001/preview', { port: 5173 })).status, 200);
  assert.equal((await (await call(plain, 'GET', '/cr/001/api/review')).json()).preview, null);
  assert.equal((await call(plain, 'GET', '/cr/001/preview')).status, 404);
});

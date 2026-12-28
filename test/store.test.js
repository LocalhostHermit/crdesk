import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore, reviewState } from '../lib/store.js';
import { createApi } from '../lib/api.js';
import { REF_PREFIX } from '../lib/name.js';

let repo;
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
const commit = (file, content, msg) => {
  fs.writeFileSync(path.join(repo, file), content);
  git('add', file);
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', msg);
  return git('rev-parse', 'HEAD');
};

// A fresh repo per test: main with one file, then a branch "feature" with two commits.
beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'store-test-'));
  git('init', '-q', '-b', 'main');
  commit('a.txt', 'one\n', 'base');
  git('switch', '-q', '-c', 'feature');
  commit('a.txt', 'one\ntwo\n', 'add two');
  commit('b.txt', 'new\n', 'add b');
  git('switch', '-q', 'main');
});

afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

const newCr = (store, extra = {}) =>
  store.create({ title: 'Add two', description: '# Summary\nAdds a line.', base: 'main', head: 'feature', ...extra });

test('create saves the CR, its description, the patch, and hidden refs', async () => {
  const store = openStore(repo);
  const cr = await newCr(store);

  assert.equal(cr.id, '001');
  assert.equal(cr.status, 'open');
  const [rev] = cr.revisions;
  assert.equal(rev.n, 1);
  assert.equal(rev.base, git('rev-parse', 'main'));
  assert.equal(rev.head, git('rev-parse', 'feature'));
  assert.deepEqual([rev.files, rev.additions, rev.deletions], [2, 2, 0]);

  assert.equal(await store.patch('001', 1), git('diff', '--no-ext-diff', '--no-color', 'main', 'feature') + '\n');
  assert.equal(await store.description('001'), '# Summary\nAdds a line.');
  assert.equal(git('rev-parse', `${REF_PREFIX}/001/rev-1/head`), rev.head);
  assert.equal(git('rev-parse', `${REF_PREFIX}/001/rev-1/base`), rev.base);
});

test('ids count up, and CRs survive reopening the store', async () => {
  await newCr(openStore(repo));
  await newCr(openStore(repo), { title: 'Second' });
  const reopened = openStore(repo);
  assert.deepEqual((await reopened.list()).map((c) => [c.id, c.title]), [['001', 'Add two'], ['002', 'Second']]);
});

test('commits stay reviewable after the branch is deleted', async () => {
  const store = openStore(repo);
  const cr = await newCr(store);
  git('branch', '-D', 'feature');
  git('reflog', 'expire', '--expire=now', '--all');
  git('gc', '-q', '--prune=now');
  assert.equal(git('cat-file', '-t', cr.revisions[0].head), 'commit');
});

test('create rejects bad input and leaves nothing behind', async () => {
  const store = openStore(repo);
  const cases = [
    [{ title: '' }, /title must not be empty/],
    [{ description: undefined }, /description is required/],
    [{ head: 'no-such-branch' }, /head "no-such-branch" is not a commit/],
    [{ base: '--output=/tmp/x' }, /base "--output=\/tmp\/x" is not a commit/],
    [{ base: 'feature', head: 'main' }, /is not an ancestor/],
    [{ head: 'main' }, /no changes/],
  ];
  for (const [extra, message] of cases) {
    await assert.rejects(newCr(store, extra), message);
  }
  assert.deepEqual(await store.list(), []);
  assert.equal(fs.existsSync(path.join(store.root, '001')), false);
});

test('a revision records new commits, keeps the old patch, and can move the base', async () => {
  const store = openStore(repo);
  await newCr(store);
  const oldPatch = await store.patch('001', 1);

  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nthree\n', 'review fix');
  git('switch', '-q', 'main');

  const cr = await store.addRevision('001', { head: 'feature', note: 'Addressed round 1' });
  assert.equal(cr.revisions.length, 2);
  assert.equal(cr.revisions[1].baseRef, 'main');
  assert.equal(cr.revisions[1].note, 'Addressed round 1');
  assert.equal(await store.patch('001', 1), oldPatch);
  assert.match(await store.patch('001', 2), /\+three/);

  await assert.rejects(store.addRevision('001', { head: 'feature' }), /nothing new/);
  await assert.rejects(store.addRevision('009', { head: 'feature' }), /no CR 009/);
});

test('API: create, read, revise, and errors', async () => {
  const api = createApi(openStore(repo));
  const call = (method, url, body, type = 'application/json') =>
    api(new Request(`http://hub${url}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': type },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }));

  let res = await call('POST', '/api/crs', { title: 'T', description: 'D', base: 'main', head: 'feature' });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).id, '001');

  assert.equal((await (await call('GET', '/api/crs')).json()).length, 1);
  assert.equal((await call('GET', '/api/crs/001')).status, 200);
  assert.equal(await (await call('GET', '/api/crs/001/description')).text(), 'D');
  assert.match(await (await call('GET', '/api/crs/001/revisions/1/patch')).text(), /^diff --git/);

  assert.equal((await call('GET', '/api/crs/002')).status, 404);
  assert.equal((await call('GET', '/api/crs/001/revisions/7/patch')).status, 404);
  assert.equal((await call('DELETE', '/api/crs/001')).status, 405);
  assert.equal((await call('POST', '/api/crs', 'not json')).status, 400);
  assert.equal((await call('POST', '/api/crs', '{}', 'text/plain')).status, 415);
  assert.equal((await call('POST', '/api/crs/001/revisions', { head: 'feature' })).status, 409);
  assert.equal(await call('GET', '/somewhere/else'), null);
});

test('two CRs created at the same moment get different ids', async () => {
  const store = openStore(repo);
  const [a, b] = await Promise.all([newCr(store), newCr(store, { title: 'Other' })]);
  assert.deepEqual([a.id, b.id].sort(), ['001', '002']);
});

test('ids keep counting past 999', async () => {
  const store = openStore(repo);
  fs.mkdirSync(path.join(store.root, '999'), { recursive: true });
  fs.mkdirSync(path.join(store.root, '1000'));
  const cr = await newCr(store);
  assert.equal(cr.id, '1001');
});

test('a CR can take a chosen id; numbering continues after it', async () => {
  const store = openStore(repo);
  assert.equal((await newCr(store, { id: '009' })).id, '009');
  assert.equal((await newCr(store)).id, '010');
  await assert.rejects(newCr(store, { id: '009' }), /CR 009 already exists/);
  await assert.rejects(newCr(store, { id: '0010' }), /CR 0010 already exists/);
  await assert.rejects(newCr(store, { id: '12' }), /id must be 3 or more digits/);
  await assert.rejects(newCr(store, { id: '../x' }), /id must be 3 or more digits/);
  assert.deepEqual((await store.list()).map((c) => c.id), ['009', '010']);
});

test('ship: only an approved CR, once; a shipped CR takes no revisions or decisions', async () => {
  const store = openStore(repo);
  const api = createApi(store);
  const cr = await newCr(store);
  const post = (path) => api(new Request(`http://hub${path}`, { method: 'POST' }));

  assert.equal((await post(`/api/crs/${cr.id}/shipped`)).status, 409); // not approved
  await store.decide(cr.id, { decision: 'approved', revision: 1 });

  const res = await post(`/api/crs/${cr.id}/shipped`);
  assert.equal(res.status, 200);
  const shipped = await res.json();
  assert.equal(shipped.status, 'shipped');
  assert.ok(Date.parse(shipped.shippedAt));
  assert.equal(shipped.review, 'approved');

  const again = await (await post(`/api/crs/${cr.id}/shipped`)).json();
  assert.equal(again.shippedAt, shipped.shippedAt);
  await assert.rejects(store.decide(cr.id, { decision: 'clear' }), { status: 409 });
  await assert.rejects(store.addRevision(cr.id, { head: 'main' }), { status: 409 });
  assert.equal((await store.get(cr.id)).status, 'shipped');
});

test('a restack (same changes, new commits) moves the latest revision and keeps the approval', async () => {
  const store = openStore(repo);
  await newCr(store);
  await store.decide('001', { decision: 'approved', revision: 1 });

  // main gains a commit the CR doesn't touch, and feature is rebased onto it: same changes.
  commit('c.txt', 'other\n', 'unrelated');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'rebase', '-q', 'main', 'feature');
  git('switch', '-q', 'main');
  const head = git('rev-parse', 'feature');

  const cr = await store.addRevision('001', { head: 'feature', note: 'restacked' });
  assert.equal(cr.restacked, true);
  assert.equal(cr.revisions.length, 1);
  assert.equal(cr.revisions[0].head, head);
  assert.equal(cr.revisions[0].base, git('rev-parse', 'main'));
  assert.ok(cr.revisions[0].restackedAt);
  assert.equal(cr.decision.head, head);
  assert.equal(git('rev-parse', `${REF_PREFIX}/001/rev-1/head`), head);
  assert.equal(reviewState(await store.get('001')), 'approved');
  assert.equal((await store.get('001')).restacked, undefined);

  // a real change after that is a new revision, and the approval goes stale
  git('switch', '-q', 'feature');
  commit('a.txt', 'one\ntwo\nthree\n', 'review fix');
  git('switch', '-q', 'main');
  const next = await store.addRevision('001', { head: 'feature' });
  assert.equal(next.restacked, undefined);
  assert.equal(next.revisions.length, 2);
  assert.equal(reviewState(next), 'stale');
});

test('a cr.json from a commit can\'t pass git options or odd revision numbers: the CR is refused', async () => {
  const store = openStore(repo);
  await newCr(store);
  await newCr(store);
  const file = path.join(repo, '.crdesk', 'crs', '002', 'cr.json');
  const good = JSON.parse(fs.readFileSync(file, 'utf8'));
  const outside = path.join(repo, 'written-by-git');
  const tamper = (fn) => {
    const cr = structuredClone(good);
    fn(cr);
    fs.writeFileSync(file, JSON.stringify(cr));
  };
  const refused = async (why) => {
    await assert.rejects(store.get('002'), (err) => err.status === 422 && why.test(err.message));
    // The list leaves it out and still shows the others.
    assert.deepEqual((await store.list()).map((c) => c.id), ['001']);
  };

  tamper((cr) => { cr.revisions[0].head = `--output=${outside}`; });
  await refused(/isn't a commit id/);
  tamper((cr) => { cr.revisions[0].base = 'main'; });
  await refused(/isn't a commit id/);
  tamper((cr) => { cr.revisions[0].n = '../../x'; });
  await refused(/numbered/);
  tamper((cr) => { cr.revisions.push({ ...cr.revisions[0], n: 3 }); });
  await refused(/numbered/);
  tamper((cr) => { cr.id = '001'; });
  await refused(/id is not 002/);
  fs.writeFileSync(file, '{ not json');
  await refused(/valid JSON/);
  assert.equal(fs.existsSync(outside), false);

  fs.writeFileSync(file, JSON.stringify(good));
  assert.equal((await store.get('002')).id, '002');
});

test('symlinks committed in the data folder are never read or written through', async () => {
  const store = openStore(repo);
  await newCr(store);
  await newCr(store);
  const crs = path.join(repo, '.crdesk', 'crs');
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-'));
  try {
    fs.writeFileSync(path.join(outside, 'secret'), 'private\n');

    // A file that is a link: refused on read.
    fs.rmSync(path.join(crs, '001', 'description.md'));
    fs.symlinkSync(path.join(outside, 'secret'), path.join(crs, '001', 'description.md'));
    await assert.rejects(store.description('001'), (err) => err.status === 422 && /symlink/.test(err.message));

    // A CR folder that is a link: the CR can't be read, and the list leaves it out.
    fs.cpSync(path.join(crs, '002'), path.join(outside, '002'), { recursive: true });
    fs.rmSync(path.join(crs, '002'), { recursive: true });
    fs.symlinkSync(path.join(outside, '002'), path.join(crs, '002'));
    await assert.rejects(store.get('002'), (err) => err.status === 422);
    assert.deepEqual((await store.list()).map((c) => c.id), ['001']);

    // Writing a file that is a link replaces the link; the file it pointed at is untouched.
    fs.symlinkSync(path.join(outside, 'secret'), path.join(crs, '001', 'guide.md'));
    await store.setGuide('001', { guide: 'new walkthrough' });
    assert.equal(fs.readFileSync(path.join(outside, 'secret'), 'utf8'), 'private\n');
    assert.equal(fs.lstatSync(path.join(crs, '001', 'guide.md')).isSymbolicLink(), false);
    assert.equal(await store.guide('001'), 'new walkthrough');
    // No temp files are left behind, and none has a guessable name.
    assert.deepEqual(fs.readdirSync(path.join(crs, '001')).filter((f) => f.endsWith('.tmp')), []);
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('comments.json that is a symlink is neither read nor written through', async () => {
  const { FileCommentStore } = await import('../lib/comments.js');
  const store = openStore(repo);
  await newCr(store);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-'));
  try {
    const target = path.join(outside, 'comments.json');
    fs.writeFileSync(target, '[]\n');
    const file = path.join(repo, '.crdesk', 'crs', '001', 'comments.json');
    fs.symlinkSync(target, file);
    const comments = new FileCommentStore(file, repo);
    await assert.rejects(comments.getAll(), /symlink/);
    assert.equal(fs.readFileSync(target, 'utf8'), '[]\n');
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

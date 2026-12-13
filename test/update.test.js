import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { githubSlug, installKind, isNewer, updateChecker, updateStarter } from '../lib/update.js';
import { createHub } from '../lib/hub.js';

const built = fs.existsSync(new URL('../diffx/dist/server.mjs', import.meta.url));
const hubDir = fileURLToPath(new URL('..', import.meta.url));
const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

test('isNewer compares x.y.z numerically, with or without a v', () => {
  assert.equal(isNewer('v0.2.0', '0.1.9'), true);
  assert.equal(isNewer('0.10.0', 'v0.9.9'), true);
  assert.equal(isNewer('v1.0.0', '1.0.0'), false);
  assert.equal(isNewer('v1.0.0', '2.0.0'), false);
});

test('githubSlug reads https and ssh remotes', () => {
  assert.equal(githubSlug('https://github.com/me/hub.git\n'), 'me/hub');
  assert.equal(githubSlug('git@github.com:me/my-hub.git'), 'me/my-hub');
  assert.equal(githubSlug('https://gitlab.com/me/hub'), null);
});

test('updateChecker asks at most once an hour and survives failures', async () => {
  let clock = 0;
  let calls = 0;
  let answer = async () => ({ tag: 'v9.0.0', url: 'https://example.invalid/r' });
  const check = updateChecker(hubDir, { now: () => clock, fetchLatest: () => { calls++; return answer(); } });

  assert.deepEqual(await check(), { current: version, canUpdate: true, latest: 'v9.0.0', url: 'https://example.invalid/r', newer: true });
  clock += 59 * 60 * 1000;
  await check();
  assert.equal(calls, 1);

  answer = async () => { throw new Error('gh: not logged in'); };
  clock += 2 * 60 * 1000;
  assert.deepEqual(await check(), { current: version, canUpdate: true, latest: null, url: null, newer: false });
  assert.equal(calls, 2);
});

test('GET /api/update answers from the checker', { skip: !built && 'diffx is not built' }, async () => {
  const none = await createHub({});
  assert.deepEqual(await (await none(new Request('http://127.0.0.1/api/update'))).json(), { current: null, latest: null, url: null, newer: false });
  const status = { current: '0.0.0', latest: 'v0.1.0', url: 'u', newer: true };
  const hub = await createHub({ checkUpdate: async () => status });
  assert.deepEqual(await (await hub(new Request('http://127.0.0.1/api/update'))).json(), status);
});

test('POST /api/update starts the update, or says why not', { skip: !built && 'diffx is not built' }, async () => {
  const post = (hub) => hub(new Request('http://127.0.0.1/api/update', { method: 'POST' }));
  assert.equal((await post(await createHub({}))).status, 501);

  let started = 0;
  const hub = await createHub({ startUpdate: () => (started++, { status: 202, body: { started: true } }) });
  const res = await post(hub);
  assert.equal(res.status, 202);
  assert.equal(started, 1);
});

test('updateStarter refuses with uncommitted changes or no upstream branch', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'update-starter-'));
  try {
    const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
    git('init', '-q');
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    git('add', 'a.txt');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'base');
    const start = updateStarter(dir, 1, path.join(dir, 'update.log'));
    assert.match(start().body.error, /no upstream/);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    const { status, body } = start();
    assert.equal(status, 409);
    assert.match(body.error, /uncommitted changes/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('installKind tells a clone, a Homebrew install, an install.sh install and anything else apart', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'install-kind-'));
  try {
    const clone = path.join(root, 'clone');
    fs.mkdirSync(path.join(clone, '.git'), { recursive: true });
    const keg = path.join(root, 'Cellar', 'crdesk', '0.1.0', 'libexec');
    fs.mkdirSync(keg, { recursive: true });
    const plain = path.join(root, 'plain');
    fs.mkdirSync(plain);
    const scripted = path.join(root, 'share', 'crdesk', '0.1.0');
    fs.mkdirSync(scripted, { recursive: true });
    fs.writeFileSync(path.join(scripted, '.install.json'), '{"bin": "/x/bin"}\n');
    assert.equal(installKind(clone), 'git');
    assert.equal(installKind(keg), 'homebrew');
    assert.equal(installKind(scripted), 'script');
    assert.equal(installKind(plain), 'other');
    assert.equal(updateStarter(plain, 1, path.join(root, 'update.log'))().status, 409);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

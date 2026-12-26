import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import http from 'node:http';
import { brewUpgrade, githubSlug, installKind, isNewer, releaseTarget, replaceExecutable, updateChecker, updateStarter } from '../lib/update.js';
import { stableExecutable } from '../lib/self.js';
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

test('updateChecker keeps an answer for an hour and a failure for 5 minutes', async () => {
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

  answer = async () => ({ tag: 'v9.1.0', url: 'https://example.invalid/r2' });
  clock += 4 * 60 * 1000;
  await check();
  assert.equal(calls, 2, 'a failure is kept for 5 minutes');
  clock += 60 * 1000;
  assert.equal((await check()).latest, 'v9.1.0');
  assert.equal(calls, 3);
  clock += 59 * 60 * 1000;
  await check();
  assert.equal(calls, 3, 'a success is kept for an hour');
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

test('updateStarter reports the last line of a failed update, and GET /api/update passes it on', { skip: !built && 'diffx is not built' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'update-failure-'));
  try {
    const git = (...args) => execFileSync('git', args, { cwd: dir });
    git('init', '-q', 'origin');
    fs.writeFileSync(path.join(dir, 'origin', 'a.txt'), 'one\n');
    git('-C', 'origin', 'add', 'a.txt');
    git('-C', 'origin', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'base');
    git('clone', '-q', 'origin', 'hub');
    const fails = [process.execPath, ['-e', 'console.log("updating..."); console.error("brew upgrade crdesk failed: Error: no network"); process.exit(1)']];
    const start = updateStarter(path.join(dir, 'hub'), 1, path.join(dir, 'update.log'), { command: fails });
    assert.equal(start().status, 202);
    assert.equal(start.failure(), null);
    for (let i = 0; i < 100 && !start.failure(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(start.failure(), 'brew upgrade crdesk failed: Error: no network');

    const hub = await createHub({ checkUpdate: async () => ({ current: '0.0.0', latest: 'v0.1.0', url: 'u', newer: true }), startUpdate: start });
    const body = await (await hub(new Request('http://127.0.0.1/api/update'))).json();
    assert.equal(body.failed, 'brew upgrade crdesk failed: Error: no network');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('brewUpgrade trusts only the formula Homebrew 6 refuses, then upgrades again', () => {
  const refused = 'Error: Refusing to load formula localhosthermit/tap/crdesk from untrusted tap localhosthermit/tap. Run brew trust --formula localhosthermit/tap/crdesk or brew trust localhosthermit/tap to trust it.';
  const calls = [];
  const logs = [];
  const answers = [{ status: 1, stderr: refused }, { status: 0, stderr: '' }, { status: 0, stderr: '' }];
  brewUpgrade('/brew', 'crdesk', { run: (_, args) => (calls.push(args.join(' ')), answers.shift()), log: (l) => logs.push(l) });
  assert.deepEqual(calls, ['upgrade crdesk', 'trust --formula localhosthermit/tap/crdesk', 'upgrade crdesk']);
  assert.match(logs[0], /trust it\. Trusting this formula only/);

  const failing = (stderr) => () => ({ status: 1, stderr });
  assert.throws(() => brewUpgrade('/brew', 'crdesk', { run: failing('Warning: x\nError: no network\n'), log: () => {} }), { message: 'brew upgrade crdesk failed: Error: no network' });
  const once = [{ status: 1, stderr: refused }, { status: 1, stderr: 'Error: Unknown command: brew trust' }];
  assert.throws(() => brewUpgrade('/brew', 'crdesk', { run: () => once.shift(), log: () => {} }), /brew trust --formula localhosthermit\/tap\/crdesk failed: Error: Unknown command/);
});

test('installKind tells the executable, a clone, a Homebrew install, an install.sh install and anything else apart', () => {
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
    // the single executable replaces itself, unless Homebrew put it there
    assert.equal(installKind(plain, { sea: true, exe: path.join(root, 'bin', 'crdesk') }), 'binary');
    assert.equal(installKind(plain, { sea: true, exe: path.join(root, 'Cellar', 'crdesk', '0.4.0', 'bin', 'crdesk') }), 'homebrew');
    assert.equal(updateStarter(plain, 1, path.join(root, 'update.log'))().status, 409);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('releaseTarget names the release file for each system', () => {
  assert.equal(releaseTarget('linux', 'x64'), 'linux-x64');
  assert.equal(releaseTarget('darwin', 'arm64'), 'macos-arm64');
  assert.equal(releaseTarget('win32', 'arm64'), 'windows-arm64.exe');
  assert.equal(releaseTarget('freebsd', 'x64'), null);
  assert.equal(releaseTarget('linux', 'ia32'), null);
});

test('replaceExecutable downloads a newer release, checks its checksum, and swaps it in', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'replace-exe-'));
  const hub = path.join(root, 'hub');
  fs.mkdirSync(hub);
  fs.writeFileSync(path.join(hub, 'package.json'), JSON.stringify({ version: '1.0.0', repository: 'https://github.com/o/r' }));
  const fresh = Buffer.from('new crdesk');
  let release = { tag_name: 'v1.1.0', assets: [] };
  const server = http.createServer((req, res) => {
    if (req.url === '/repos/o/r/releases/latest') return res.end(JSON.stringify(release));
    if (req.url.startsWith('/dl/')) return res.end(fresh);
    res.statusCode = 404;
    res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const api = `http://127.0.0.1:${server.address().port}`;
  const asset = (name, bytes = fresh) => ({ name, digest: `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`, browser_download_url: `${api}/dl/${name}` });
  try {
    for (const [platform, file] of [['linux', 'crdesk'], ['win32', 'crdesk.exe']]) {
      const exe = path.join(root, file);
      fs.writeFileSync(exe, 'old crdesk');
      const target = releaseTarget(platform, 'x64');
      release = { tag_name: 'v1.1.0', assets: [asset(`crdesk-1.1.0-${target}`)] };
      assert.equal(await replaceExecutable(hub, exe, { api, platform, arch: 'x64' }), '1.1.0', platform);
      assert.equal(fs.readFileSync(exe, 'utf8'), 'new crdesk', platform);
      assert.equal(fs.existsSync(`${exe}.new`), false, platform);
      // Windows keeps the old one aside: a running .exe can be renamed, not overwritten
      assert.equal(fs.existsSync(`${exe}.old`), platform === 'win32', platform);
    }
    const exe = path.join(root, 'crdesk');
    fs.writeFileSync(exe, 'old crdesk');
    release = { tag_name: 'v1.1.0', assets: [asset('crdesk-1.1.0-linux-x64', Buffer.from('something else'))] };
    await assert.rejects(replaceExecutable(hub, exe, { api, platform: 'linux', arch: 'x64' }), /checksum doesn't match/);
    assert.equal(fs.readFileSync(exe, 'utf8'), 'old crdesk');
    release = { tag_name: 'v1.1.0', assets: [] };
    await assert.rejects(replaceExecutable(hub, exe, { api, platform: 'linux', arch: 'x64' }), /has no crdesk-1\.1\.0-linux-x64/);
    release = { tag_name: 'v1.0.0', assets: [] };
    assert.equal(await replaceExecutable(hub, exe, { api, platform: 'linux', arch: 'x64' }), null);
  } finally {
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('stableExecutable names a Homebrew install through its opt link', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stable-exe-'));
  try {
    const cellar = path.join(root, 'Cellar', 'crdesk', '0.4.0', 'bin', 'crdesk');
    const opt = path.join(root, 'opt', 'crdesk', 'bin', 'crdesk');
    for (const f of [cellar, opt]) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, '');
    }
    assert.equal(stableExecutable(cellar), opt);
    fs.rmSync(opt);
    assert.equal(stableExecutable(cellar), cellar); // no opt link: the path as it is
    assert.equal(stableExecutable(path.join(root, 'bin', 'crdesk')), path.join(root, 'bin', 'crdesk'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

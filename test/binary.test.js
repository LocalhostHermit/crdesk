// Builds the single executable from this checkout and runs it. Slow (it packs a release tree), so it
// runs only when CRDESK_SEA_NODE names a Node 26.9+ binary to build it with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAME } from '../lib/name.js';

const node = process.env.CRDESK_SEA_NODE;
const skip = !node && 'set CRDESK_SEA_NODE to a Node 26.9+ binary to build and test the single executable';
const root = fileURLToPath(new URL('..', import.meta.url));

const get = (port, url) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: url, agent: false }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
  }).on('error', reject);
});

test('the single executable runs the CLI and the hub', { skip, timeout: 600_000 }, async () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'binary-test-')));
  try {
    // the checkout as it is, uncommitted changes included
    const ref = execFileSync('git', ['-C', root, 'stash', 'create'], { encoding: 'utf8' }).trim() || 'HEAD';
    const tarball = execFileSync('bash', [path.join(root, 'scripts', 'package.sh'), ref, '0.0.0', tmp], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim().split('\n').at(-1);
    // from inside tmp: tar on Windows reads a C:\... path as a remote host
    execFileSync('tar', ['-xzf', path.basename(tarball)], { cwd: tmp });
    const exe = path.join(tmp, process.platform === 'win32' ? `${NAME}.exe` : NAME);
    execFileSync(node, [path.join(root, 'scripts', 'build-binary.mjs'), '--tree', path.join(tmp, `${NAME}-0.0.0`), '--node', node, '--out', exe], { stdio: 'inherit' });

    const env = { ...process.env, HOME: path.join(tmp, 'home'), USERPROFILE: path.join(tmp, 'home'), XDG_STATE_HOME: path.join(tmp, 'state') };
    const run = (...args) => {
      const r = spawnSync(exe, args, { cwd: repo, encoding: 'utf8', env });
      return { code: r.status, out: r.stdout + r.stderr };
    };
    const repo = path.join(tmp, 'repo');
    fs.mkdirSync(repo);
    const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
    git('init', '-q', '-b', 'main');
    git('commit', '-q', '--allow-empty', '-m', 'init');

    assert.equal(run('--version').out.trim(), JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version);
    assert.equal(run('guide').out, fs.readFileSync(path.join(root, 'docs', 'agent-guide.md'), 'utf8'));

    // agent files name the executable itself, and hold the whole guide
    assert.equal(run('install', 'codex').code, 0);
    const skill = fs.readFileSync(path.join(env.HOME, '.agents', 'skills', NAME, 'SKILL.md'), 'utf8');
    assert.ok(skill.includes(`run \`"${exe}" --version\``));
    assert.ok(skill.includes(fs.readFileSync(path.join(root, 'docs', 'agent-guide.md'), 'utf8')));

    const port = 39000 + Math.floor(Math.random() * 900);
    const up = run('up', '--port', String(port));
    assert.equal(up.code, 0, up.out);
    try {
      const home = await get(port, '/');
      assert.equal(home.status, 200);
      const script = home.body.match(/src="(\/assets\/[^"]+\.js)"/)[1];
      assert.match((await get(port, script)).type, /javascript/);
      assert.deepEqual(JSON.parse((await get(port, '/r/repo/api/crs')).body), []);
    } finally {
      assert.equal(run('down', '--all').code, 0);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

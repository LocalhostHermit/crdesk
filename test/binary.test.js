// Builds the single executable from this checkout and runs it. Slow (it packs a release tree), so it
// runs only when CRDESK_SEA_NODE names a Node 26.9+ binary to build it with. With CRDESK_BREW_TEST
// set, on a machine with Homebrew, it also installs the executable with the formula
// scripts/formula.sh writes, from a tap it adds and removes again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAME } from '../lib/name.js';

const node = process.env.CRDESK_SEA_NODE;
const skip = !node && 'set CRDESK_SEA_NODE to a Node 26.9+ binary to build and test the single executable';
const root = fileURLToPath(new URL('..', import.meta.url));

// Like spawnSync, but lets this process keep serving (the fake release server below) meanwhile.
const runAsync = (file, args, options) => new Promise((resolve, reject) => {
  const child = spawn(file, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('error', reject);
  child.on('close', (code) => resolve({ code, out }));
});

const get = (port, url) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: url, agent: false }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
  }).on('error', reject);
});

test('the single executable runs the CLI and the hub', { skip, timeout: 600_000 }, async (t) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'binary-test-')));
  try {
    // the checkout as it is, uncommitted changes included
    const ref = execFileSync('git', ['-C', root, 'stash', 'create'], { encoding: 'utf8' }).trim() || 'HEAD';
    const tarball = execFileSync('bash', [path.join(root, 'scripts', 'package.sh'), ref, '0.0.0', tmp], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim().split('\n').at(-1);
    // from inside tmp: tar on Windows reads a C:\... path as a remote host
    execFileSync('tar', ['-xzf', path.basename(tarball)], { cwd: tmp });
    const exe = path.join(tmp, process.platform === 'win32' ? `${NAME}.exe` : NAME);
    execFileSync(node, [path.join(root, 'scripts', 'build-binary.mjs'), '--tree', path.join(tmp, `${NAME}-0.0.0`), '--node', node, '--out', exe], { stdio: 'inherit' });

    const env = { ...process.env, CRDESK_NO_TELEMETRY: '1', HOME: path.join(tmp, 'home'), USERPROFILE: path.join(tmp, 'home'), XDG_STATE_HOME: path.join(tmp, 'state') };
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

    // install.sh / install.ps1 and `update`, against a fake GitHub release whose file is this executable
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
    const target = `${{ darwin: 'macos', linux: 'linux', win32: 'windows' }[process.platform]}-${process.arch}${process.platform === 'win32' ? '.exe' : ''}`;
    const bytes = fs.readFileSync(exe);
    const digest = `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
    let tag = version;
    const server = http.createServer((req, res) => {
      const base = `http://127.0.0.1:${server.address().port}`;
      const asset = (name) => ({ url: `${base}/a/${name}`, name, uploader: { login: 'x' }, size: bytes.length, digest: name.endsWith('.tar.gz') ? 'sha256:00' : digest, browser_download_url: `${base}/dl/${name}` });
      if (req.url === '/repos/localhosthermit/crdesk/releases/latest') {
        return res.end(JSON.stringify({ tag_name: `v${tag}`, assets: [asset(`crdesk-${tag}.tar.gz`), asset(`crdesk-${tag}-${target}`)] }));
      }
      if (req.url.startsWith('/dl/')) return res.end(bytes);
      res.statusCode = 404;
      res.end();
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      const bin = path.join(tmp, 'bin');
      const share = path.join(tmp, 'share');
      const installEnv = { ...env, CRDESK_API: `http://127.0.0.1:${server.address().port}`, CRDESK_BIN: bin, CRDESK_HOME: share };
      const installer = process.platform === 'win32'
        ? ['powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'install.ps1')]]
        : ['sh', [path.join(root, 'install.sh')]];
      if (process.platform !== 'win32') {
        // the folder an install before 0.4.0 left, which install.sh removes
        fs.mkdirSync(path.join(share, '0.3.2'), { recursive: true });
        fs.symlinkSync('0.3.2', path.join(share, 'current'));
      }
      const installed = path.join(bin, process.platform === 'win32' ? `${NAME}.exe` : NAME);
      const first = await runAsync(...installer, { env: installEnv });
      assert.equal(first.code, 0, first.out);
      assert.match(first.out, new RegExp(`installed crdesk ${version.replace(/\./g, '\\.')}`));
      assert.match(first.out, new RegExp(`downloading crdesk .* \\(${Math.floor(bytes.length / 1048576)} MB\\)`));
      assert.equal(execFileSync(installed, ['--version'], { encoding: 'utf8' }).trim(), version);
      if (process.platform !== 'win32') assert.equal(fs.existsSync(share), false, first.out);
      assert.match((await runAsync(...installer, { env: installEnv })).out, /already installed/);

      // a newer release: update downloads it, checks it and swaps it in
      tag = '99.0.0';
      const updated = await runAsync(installed, ['update'], { cwd: tmp, env: installEnv });
      assert.equal(updated.code, 0, updated.out);
      assert.match(updated.out, /installed crdesk 99\.0\.0/);
      assert.equal(execFileSync(installed, ['--version'], { encoding: 'utf8' }).trim(), version);
      // on Windows the copy that ran the update was moved aside; the next start deletes it
      assert.equal(fs.existsSync(`${installed}.old`), false);
      tag = version;
      assert.match((await runAsync(installed, ['update'], { cwd: tmp, env: installEnv })).out, /already up to date/);
    } finally {
      server.close();
    }

    if (process.env.CRDESK_BREW_TEST && process.platform !== 'win32' && spawnSync('brew', ['--version']).status === 0) {
      // the formula, pointing at this executable for this system (the other three are never fetched)
      const files = path.join(tmp, 'release');
      fs.mkdirSync(files);
      fs.copyFileSync(exe, path.join(files, `crdesk-${version}-${target}`));
      const sum = crypto.createHash('sha256').update(bytes).digest('hex');
      fs.writeFileSync(path.join(tmp, 'sums'), ['macos-arm64', 'macos-x64', 'linux-arm64', 'linux-x64'].map((t) => `${sum}  crdesk-${version}-${t}\n`).join(''));
      const formula = execFileSync('bash', [path.join(root, 'scripts', 'formula.sh'), version, `file://${files}`, path.join(tmp, 'sums')], { encoding: 'utf8' });
      const brewEnv = { ...env, HOMEBREW_NO_AUTO_UPDATE: '1', HOMEBREW_NO_ANALYTICS: '1', HOMEBREW_NO_ENV_HINTS: '1' };
      const brew = (...args) => {
        const r = spawnSync('brew', args, { encoding: 'utf8', env: brewEnv });
        assert.equal(r.status, 0, `brew ${args.join(' ')}\n${r.stdout}${r.stderr}`);
        return r.stdout.trim();
      };
      const tap = 'crdesk-test/local';
      brew('tap-new', '--no-git', tap);
      try {
        const tapDir = path.join(brew('--repository'), 'Library', 'Taps', 'crdesk-test', 'homebrew-local');
        fs.writeFileSync(path.join(tapDir, 'Formula', `${NAME}.rb`), formula);
        brew('install', `${tap}/${NAME}`);
        const prefix = brew('--prefix');
        const brewed = path.join(prefix, 'bin', NAME);
        assert.equal(execFileSync(brewed, ['--version'], { encoding: 'utf8' }).trim(), version);
        brew('test', `${tap}/${NAME}`);
        // agent files name Homebrew's opt link, which survives upgrades, not the versioned Cellar path
        const brewHome = path.join(tmp, 'brew-home');
        execFileSync(brewed, ['install', 'codex'], { env: { ...env, HOME: brewHome, USERPROFILE: brewHome } });
        const file = fs.readFileSync(path.join(brewHome, '.agents', 'skills', NAME, 'SKILL.md'), 'utf8');
        assert.ok(file.includes(`run \`"${fs.realpathSync(prefix)}/opt/${NAME}/bin/${NAME}" --version\``) || file.includes(`run \`"${prefix}/opt/${NAME}/bin/${NAME}" --version\``), file.slice(0, 600));
        t.diagnostic(`installed and checked with Homebrew, at ${brewed}`);
      } finally {
        spawnSync('brew', ['uninstall', '--force', `${tap}/${NAME}`], { env: brewEnv });
        spawnSync('brew', ['untap', tap], { env: brewEnv });
      }
    }
  } finally {
    // Windows can keep the executable locked for a moment after its process exits. A folder that
    // still can't be deleted is reported, not thrown, so it doesn't replace the test's own error.
    try {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    } catch (e) {
      t.diagnostic(`couldn't delete ${tmp}: ${e.message}`);
    }
  }
});

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, NAME } from '../lib/name.js';

const built = fs.existsSync(new URL('../diffx/dist/server.mjs', import.meta.url));
const skip = !built && 'diffx is not built: run npm run build:diffx';
const MAIN = fileURLToPath(new URL('../bin/main.js', import.meta.url));

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'main-test-')));
const state = path.join(tmp, 'state');
// The hubs these tests start never see the real home folder or global npm folder (the hub relinks
// the command and the Claude Code skill there when it starts).
const env = { ...process.env, CRDESK_NO_TELEMETRY: '1', XDG_STATE_HOME: state, HOME: path.join(tmp, 'home'), USERPROFILE: path.join(tmp, 'home'), NPM_CONFIG_PREFIX: path.join(tmp, 'npm') };
after(() => {
  spawnSync(process.execPath, [MAIN, 'down', '--all'], { env });
  fs.rmSync(tmp, { recursive: true, force: true });
});

function makeRepo(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  const g = (...args) => execFileSync('git', ['-C', dir, ...args]);
  g('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  g('add', '.');
  g('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'base');
  return dir;
}

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

const run = (cwd, ...args) => {
  const r = spawnSync(process.execPath, [MAIN, ...args], { cwd, encoding: 'utf8', env });
  return { code: r.status, out: r.stdout + r.stderr };
};
const hubPid = () => JSON.parse(fs.readFileSync(path.join(state, NAME, 'hub.json'), 'utf8')).pid;
// A fresh connection each time: fetch would reuse a kept-alive socket to a hub that was restarted.
const served = (port) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: '/api/repos', agent: false }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => resolve(JSON.parse(body).map((r) => r.key)));
  }).on('error', reject);
});
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('--help prints the usage; a bad command or option fails and points to it', () => {
  for (const args of [['--help'], ['-h'], ['help'], ['up', '--help']]) {
    const r = run(tmp, ...args);
    assert.equal(r.code, 0, args.join(' '));
    assert.match(r.out, /^Usage: \S+ <command> \[options\]/);
    assert.match(r.out, /wait .*exits 10 when approved, 11 when changes/s);
  }
  const none = run(tmp);
  assert.equal(none.code, 1);
  assert.match(none.out, /no command given[\s\S]*Usage:/);
  assert.match(run(tmp, 'frob').out, /unknown command: frob/);
  const bad = run(tmp, 'up', '--nope');
  assert.equal(bad.code, 1);
  assert.match(bad.out, /--nope[\s\S]*--help" for usage/);
});

test('guide prints the agent guide', () => {
  const r = run(tmp, 'guide');
  assert.equal(r.code, 0);
  assert.equal(r.out, fs.readFileSync(new URL('../docs/agent-guide.md', import.meta.url), 'utf8'));
});

test('up / down / status / start / stop', { skip }, async () => {
  const port = String(await freePort());
  const a = makeRepo('alpha');
  const b = makeRepo('beta');
  fs.mkdirSync(path.join(a, 'sub'));

  assert.equal(run(tmp, 'status', '--port', port).code, 3);
  const notRepo = run(tmp, 'up', '--repo', tmp, '--port', port);
  assert.equal(notRepo.code, 1);
  assert.match(notRepo.out, /not a git repository/);

  // up outside any repo starts the hub serving only the repos it already knows: none yet.
  const outside = run(tmp, 'up', '--port', port);
  assert.equal(outside.code, 0, outside.out);
  const pid = hubPid();
  assert.ok(alive(pid));
  assert.deepEqual(await served(port), []);

  // up from inside a repo (a subfolder) adds that repo to the running hub.
  const first = run(path.join(a, 'sub'), 'up', '--port', port);
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, new RegExp(`alpha +http://127\\.0\\.0\\.1:${port}/r/alpha/`));
  assert.equal(hubPid(), pid);
  assert.match(fs.readFileSync(path.join(a, '.git', 'info', 'exclude'), 'utf8'), new RegExp(`^${DATA_DIR.replace('.', '\\.')}/$`, 'm'));

  // up for another repo adds it to the same hub; up again changes nothing.
  assert.equal(run(tmp, 'up', '--repo', b, '--port', port).code, 0);
  assert.equal(run(a, 'up', '--port', port).code, 0);
  assert.equal(hubPid(), pid);
  assert.deepEqual(await served(port), ['alpha', 'beta']);
  assert.match(run(tmp, 'status', '--port', port).out, /alpha[\s\S]*beta/);

  // down in a repo stops serving it; the hub keeps serving the other.
  assert.match(run(a, 'down', '--port', port).out, /stopped serving/);
  assert.ok(alive(pid));
  assert.deepEqual(await served(port), ['beta']);

  // down --all stops the hub; up again brings back the saved repos (beta only now).
  assert.match(run(tmp, 'down', '--all', '--port', port).out, /stopped/);
  assert.ok(!alive(pid));
  assert.equal(run(tmp, 'status', '--port', port).code, 3);
  fs.mkdirSync(path.join(tmp, 'plain'));
  assert.equal(run(tmp, 'up', '--repo', path.join(tmp, 'plain'), '--port', port).code, 1);
  assert.equal(run(b, 'up', '--port', port).code, 0);
  assert.deepEqual(await served(port), ['beta']);

  // stop, from inside a repo, stops the whole hub; start brings it back with the saved repos and
  // adds none, even from inside another repo.
  const pid2 = hubPid();
  assert.match(run(b, 'stop', '--port', port).out, /stopped \(port/);
  assert.ok(!alive(pid2));
  assert.match(run(tmp, 'stop', '--port', port).out, /not running/);
  assert.equal(run(a, 'start', '--port', port).code, 0);
  assert.deepEqual(await served(port), ['beta']);

  // The last repo going down stops the hub.
  const pid3 = hubPid();
  assert.match(run(b, 'down', '--port', port).out, /stopped serving[\s\S]*stopped \(port/);
  assert.ok(!alive(pid3));
});

test('uninstall lists what it removes, asks, then removes it; --purge also deletes review data', { skip }, async () => {
  const port = String(await freePort());
  const repo = makeRepo('gamma');
  assert.equal(run(repo, 'up', '--port', port).code, 0);
  const g = (...args) => execFileSync('git', ['-C', repo, ...args]);
  g('switch', '-q', '-c', 'f');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'b\n');
  g('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-am', 'change');
  g('switch', '-q', 'main');
  const created = await fetch(`http://127.0.0.1:${port}/r/gamma/api/crs`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'T', description: 'D', base: 'main', head: 'f' }),
  });
  assert.equal(created.status, 201);
  assert.ok(fs.existsSync(path.join(repo, DATA_DIR)));
  assert.notEqual(execFileSync('git', ['-C', repo, 'for-each-ref', `refs/${NAME}/`], { encoding: 'utf8' }), '');
  assert.equal(run(repo, 'install', 'codex').code, 0);
  assert.equal(run(repo, 'install', 'gemini').code, 0);
  const aider = path.join(tmp, 'home', '.aider.conf.yml');
  fs.writeFileSync(aider, 'model: x\n');
  assert.equal(run(repo, 'install', 'aider').code, 0);
  assert.match(fs.readFileSync(aider, 'utf8'), /read:/);
  const skill = path.join(tmp, 'home', '.agents', 'skills', NAME, 'SKILL.md');
  const gemini = path.join(tmp, 'home', '.gemini', 'commands', `${NAME}.toml`);
  fs.appendFileSync(gemini, '\n# mine\n');
  const pid = hubPid();

  const asked = run(repo, 'uninstall', '--port', port);
  assert.equal(asked.code, 1, 'without a terminal to ask on, it needs --yes');
  assert.match(asked.out, /will:[\s\S]*stop the hub[\s\S]*delete .*SKILL\.md[\s\S]*keep .*\.toml \(you edited it\)[\s\S]*add --yes/);
  assert.ok(alive(pid));

  const done = run(repo, 'uninstall', '--yes', '--purge', '--port', port);
  assert.equal(done.code, 0, done.out);
  assert.ok(!alive(pid));
  assert.ok(!fs.existsSync(skill));
  assert.ok(!fs.existsSync(path.dirname(skill)), "crdesk's empty skill folder goes too");
  assert.ok(fs.existsSync(gemini), 'an edited file stays');
  assert.equal(fs.readFileSync(aider, 'utf8'), 'model: x\n', "the guide comes out of Aider's config");
  assert.ok(!fs.existsSync(path.join(state, NAME)));
  assert.ok(!fs.existsSync(path.join(repo, DATA_DIR)));
  assert.equal(execFileSync('git', ['-C', repo, 'for-each-ref', `refs/${NAME}/`], { encoding: 'utf8' }), '');
  assert.doesNotMatch(fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8'), new RegExp(`^${DATA_DIR.replace('.', '\\.')}/$`, 'm'));
  assert.match(done.out, /a git clone: delete it yourself/);
});

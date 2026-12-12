import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AGENTS, addAiderRead, install, render, stableHubDir } from '../lib/install.js';
import { NAME } from '../lib/name.js';

const MAIN = new URL('../bin/main.js', import.meta.url).pathname;
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'install-test-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const dir = (name) => {
  const d = path.join(tmp, `${name}-${n++}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const hub = '/opt/hub';
const guide = path.join(hub, 'docs', 'agent-guide.md');

test('stableHubDir: the opt link for Homebrew, "current" for install.sh, else the folder itself', () => {
  const brew = dir('brew');
  const cellar = path.join(brew, 'Cellar', NAME, '1.2.3', 'libexec');
  fs.mkdirSync(cellar, { recursive: true });
  fs.mkdirSync(path.join(brew, 'opt'));
  fs.symlinkSync(path.join(brew, 'Cellar', NAME, '1.2.3'), path.join(brew, 'opt', NAME));
  assert.equal(stableHubDir(cellar), path.join(brew, 'opt', NAME, 'libexec'));

  const share = dir('share');
  fs.mkdirSync(path.join(share, '1.2.3'));
  fs.symlinkSync('1.2.3', path.join(share, 'current'));
  assert.equal(stableHubDir(path.join(share, '1.2.3')), path.join(share, 'current'));
  fs.mkdirSync(path.join(share, '1.2.2'));
  assert.equal(stableHubDir(path.join(share, '1.2.2')), path.join(share, '1.2.2'));

  const clone = dir('clone');
  assert.equal(stableHubDir(clone), clone);
});

test('every agent with a file of its own gets one that points at the guide', () => {
  for (const [agent, spec] of Object.entries(AGENTS)) {
    if (!['skill', 'opencode', 'gemini', 'workflow'].includes(spec.kind)) continue;
    const home = dir(agent);
    assert.deepEqual(install(agent, { base: home, project: false, hub }), { file: path.join(home, spec.global ?? spec.project), status: 'installed' }, agent);
    const text = fs.readFileSync(path.join(home, spec.global ?? spec.project), 'utf8');
    assert.ok(text.includes(guide), agent);
    assert.match(text, /wait --cr <id>/, agent);
  }
  assert.match(render('claude-code', hub), new RegExp(`^---\\nname: ${NAME}\\ndescription: ".+"\\n---\\n`));
  assert.match(render('claude-code', hub), /run_in_background: true/);
  assert.doesNotMatch(render('codex', hub), /run_in_background/);
  assert.match(render('gemini', hub), /^description = ".+"\nprompt = '''\n[\s\S]+'''\n$/);
});

test('install: projects, files already there, and links are left alone without --force', () => {
  const repo = dir('repo');
  assert.equal(install('copilot', { base: repo, project: true, hub }).file, path.join(repo, '.github', 'skills', NAME, 'SKILL.md'));
  assert.equal(install('copilot', { base: repo, project: true, hub }).status, 'present');

  const home = dir('home');
  const file = path.join(home, AGENTS.codex.global);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'mine\n');
  assert.equal(install('codex', { base: home, project: false, hub }).status, 'skipped');
  assert.equal(fs.readFileSync(file, 'utf8'), 'mine\n');
  assert.equal(install('codex', { base: home, project: false, hub, force: true }).status, 'installed');
  assert.ok(fs.readFileSync(file, 'utf8').includes(guide));

  // A skill folder that links into the hub (the old setup) is never written through.
  const linked = dir('linked');
  const target = dir('hub-skill');
  fs.writeFileSync(path.join(target, 'SKILL.md'), 'hub copy\n');
  fs.mkdirSync(path.join(linked, '.claude', 'skills'), { recursive: true });
  fs.symlinkSync(target, path.join(linked, '.claude', 'skills', NAME));
  const r = install('claude-code', { base: linked, project: false, hub });
  assert.equal(r.status, 'skipped');
  assert.match(r.note, /is a link to .*--force/);
  assert.equal(install('claude-code', { base: linked, project: false, hub, force: true }).status, 'installed');
  assert.equal(fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8'), 'hub copy\n');
  assert.ok(!fs.lstatSync(path.join(linked, '.claude', 'skills', NAME)).isSymbolicLink());
});

test('aider: the guide is added to read:, however the list is written', () => {
  const g = '/g.md';
  assert.equal(addAiderRead('', g), 'read:\n  - "/g.md"\n');
  assert.equal(addAiderRead('model: x', g), 'model: x\nread:\n  - "/g.md"\n');
  assert.equal(addAiderRead('read:\n    - a.md\nmodel: x\n', g), 'read:\n    - a.md\n    - "/g.md"\nmodel: x\n');
  assert.equal(addAiderRead('read: a.md\n', g), 'read:\n  - a.md\n  - "/g.md"\n');
  assert.equal(addAiderRead('read: [a.md]\n', g), 'read: [a.md, "/g.md"]\n');
  assert.equal(addAiderRead('read: []\n', g), 'read: ["/g.md"]\n');
  assert.equal(addAiderRead('read: [a.md,\n  b.md]\n', g), null);

  const home = dir('aider');
  fs.writeFileSync(path.join(home, '.aider.conf.yml'), 'read: |\n  odd\n');
  assert.equal(install('aider', { base: home, project: false, hub }).status, 'skipped');
  fs.writeFileSync(path.join(home, '.aider.conf.yml'), 'model: x\n');
  assert.equal(install('aider', { base: home, project: false, hub }).status, 'installed');
  assert.equal(install('aider', { base: home, project: false, hub }).status, 'present');
  assert.equal(fs.readFileSync(path.join(home, '.aider.conf.yml'), 'utf8'), `model: x\nread:\n  - ${JSON.stringify(guide)}\n`);
});

test('the install command: lists agents, installs into HOME or the repo, and refuses unknown agents', () => {
  const home = dir('cli-home');
  const repo = dir('cli-repo');
  execFileSync('git', ['-C', repo, 'init', '-q']);
  const run = (cwd, ...args) => {
    const r = spawnSync(process.execPath, [MAIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, HOME: home, XDG_STATE_HOME: path.join(home, 'state') } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const list = run(repo, 'install');
  assert.equal(list.code, 0);
  for (const agent of Object.keys(AGENTS)) assert.match(list.out, new RegExp(`^  ${agent} `, 'm'));

  const global = run(repo, 'install', 'opencode');
  assert.equal(global.code, 0, global.out);
  assert.ok(fs.existsSync(path.join(home, '.config', 'opencode', 'commands', `${NAME}.md`)));
  assert.match(global.out, /Next: run \/crdesk in OpenCode/);

  const local = run(repo, 'install', 'opencode', '--project');
  assert.equal(local.code, 0, local.out);
  assert.ok(fs.existsSync(path.join(repo, '.opencode', 'commands', `${NAME}.md`)));

  const cursor = run(repo, 'install', 'cursor');
  assert.equal(cursor.code, 0, cursor.out);
  assert.match(cursor.out, /reads it only from a project/);
  assert.ok(fs.existsSync(path.join(repo, '.cursor', 'skills', NAME, 'SKILL.md')));
  assert.equal(run(tmp, 'install', 'cursor').code, 1);

  const bad = run(repo, 'install', 'frob');
  assert.equal(bad.code, 1);
  assert.match(bad.out, /unknown agent: frob/);
  assert.equal(run(repo, 'install', 'codex', 'extra').code, 1);
});

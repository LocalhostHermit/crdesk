import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENTS, addAiderRead, findInstalled, install, readStamp, refresh, render, stableHubDir } from '../lib/install.js';
import { NAME } from '../lib/name.js';

const MAIN = fileURLToPath(new URL('../bin/main.js', import.meta.url));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'install-test-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const dir = (name) => {
  const d = path.join(tmp, `${name}-${n++}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const hub = '/opt/hub';
const guide = path.join(hub, 'docs', 'agent-guide.md'); // Aider reads it
const main = `node "${path.join(hub, 'bin', 'main.js')}"`;
const at = { command: main, version: '1.2.3', guide: '# The guide\n\nRun `crdesk up`.\n', guideFile: guide };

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

test('every agent with a file of its own gets the whole guide, stamped with the version', () => {
  for (const [agent, spec] of Object.entries(AGENTS)) {
    if (!['skill', 'opencode', 'gemini', 'workflow'].includes(spec.kind)) continue;
    const home = dir(agent);
    assert.deepEqual(install(agent, { base: home, project: false, ...at }), { file: path.join(home, spec.global ?? spec.project), status: 'installed' }, agent);
    const text = fs.readFileSync(path.join(home, spec.global ?? spec.project), 'utf8');
    assert.ok(text.includes(at.guide), agent);
    assert.ok(text.includes(`run \`${main} --version\`. If it prints a version other than 1.2.3, run \`${main} install ${agent}\``), agent);
    assert.ok(text.includes(`Where the guide says \`crdesk\`, run \`${main}\`.`), agent);
    assert.match(text, /wait --cr <id>/, agent);
    assert.deepEqual(readStamp(text), { version: '1.2.3', edited: false }, agent);
  }
  const skill = render('claude-code', { ...at, project: false });
  assert.match(skill, new RegExp(`^---\\nname: ${NAME}\\ndescription: ".+"\\n---\\n<!-- ${NAME} 1\\.2\\.3 sha256:[0-9a-f]{16} -->\\n`));
  assert.match(skill, /run_in_background: true/);
  assert.doesNotMatch(render('codex', { ...at, project: false }), /run_in_background/);
  assert.match(render('codex', { ...at, project: true }), /install codex --project`/);
  assert.match(render('cursor', { ...at, project: true }), /install cursor`/); // Cursor is always for a project
  assert.match(render('gemini', { ...at, project: false }), new RegExp(`^# ${NAME} 1\\.2\\.3 sha256:[0-9a-f]{16}\\ndescription = ".+"\\nprompt = '''\\n[\\s\\S]+'''\\n$`));
  assert.equal(readStamp('# my own notes\n'), null);
  assert.equal(readStamp(skill.replace('Run `crdesk up`', 'Run `crdesk up` twice')).edited, true);
});

test('an out-of-date file from crdesk is updated; an edited one is left alone without --force', () => {
  const home = dir('update-home');
  const file = path.join(home, AGENTS.codex.global);
  install('codex', { base: home, project: false, ...at });
  assert.equal(install('codex', { base: home, project: false, ...at, version: '1.3.0' }).status, 'updated');
  assert.equal(readStamp(fs.readFileSync(file, 'utf8')).version, '1.3.0');

  fs.appendFileSync(file, 'my note\n');
  const r = install('codex', { base: home, project: false, ...at, version: '1.4.0' });
  assert.equal(r.status, 'skipped');
  assert.match(r.note, /edited since crdesk wrote it; --force replaces it/);
  assert.equal(install('codex', { base: home, project: false, ...at, version: '1.4.0', force: true }).status, 'installed');
});

test('findInstalled and refresh: out-of-date files are rewritten, edited ones and other files are not', () => {
  const home = dir('refresh-home');
  const repo = dir('refresh-repo');
  install('claude-code', { base: home, project: false, ...at });
  install('opencode', { base: repo, project: true, ...at });
  install('gemini', { base: home, project: false, ...at });
  fs.appendFileSync(path.join(home, AGENTS.gemini.global), '# mine\n');
  fs.mkdirSync(path.join(home, '.agents', 'skills', NAME), { recursive: true });
  fs.writeFileSync(path.join(home, AGENTS.codex.global), 'not from crdesk\n');

  const newer = { home, repos: [repo], ...at, version: '2.0.0', guide: '# The new guide\n' };
  const found = findInstalled(newer);
  assert.deepEqual(found.map((f) => [f.agent, f.project, f.version, f.edited, f.current]), [
    ['claude-code', false, '1.2.3', false, false],
    ['opencode', true, '1.2.3', false, false],
    ['gemini', false, '1.2.3', true, false],
  ]);
  refresh(newer);
  assert.deepEqual(findInstalled(newer).map((f) => [f.agent, f.version, f.current]), [
    ['claude-code', '2.0.0', true], ['opencode', '2.0.0', true], ['gemini', '1.2.3', false],
  ]);
  assert.ok(fs.readFileSync(path.join(repo, AGENTS.opencode.project), 'utf8').includes('# The new guide'));
  assert.equal(fs.readFileSync(path.join(home, AGENTS.codex.global), 'utf8'), 'not from crdesk\n');
});

test('install: projects, files already there, and links are left alone without --force', () => {
  const repo = dir('repo');
  assert.equal(install('copilot', { base: repo, project: true, ...at }).file, path.join(repo, '.github', 'skills', NAME, 'SKILL.md'));
  assert.equal(install('copilot', { base: repo, project: true, ...at }).status, 'present');

  const home = dir('home');
  const file = path.join(home, AGENTS.codex.global);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'mine\n');
  assert.equal(install('codex', { base: home, project: false, ...at }).status, 'skipped');
  assert.equal(fs.readFileSync(file, 'utf8'), 'mine\n');
  assert.equal(install('codex', { base: home, project: false, ...at, force: true }).status, 'installed');
  assert.ok(fs.readFileSync(file, 'utf8').includes(at.guide));

  // A skill folder that links into the hub (the old setup) is never written through.
  const linked = dir('linked');
  const target = dir('hub-skill');
  fs.writeFileSync(path.join(target, 'SKILL.md'), 'hub copy\n');
  fs.mkdirSync(path.join(linked, '.claude', 'skills'), { recursive: true });
  fs.symlinkSync(target, path.join(linked, '.claude', 'skills', NAME));
  const r = install('claude-code', { base: linked, project: false, ...at });
  assert.equal(r.status, 'skipped');
  assert.match(r.note, /is a link to .*--force/);
  assert.equal(install('claude-code', { base: linked, project: false, ...at, force: true }).status, 'installed');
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
  assert.equal(install('aider', { base: home, project: false, ...at }).status, 'skipped');
  fs.writeFileSync(path.join(home, '.aider.conf.yml'), 'model: x\n');
  assert.equal(install('aider', { base: home, project: false, ...at }).status, 'installed');
  assert.equal(install('aider', { base: home, project: false, ...at }).status, 'present');
  assert.equal(fs.readFileSync(path.join(home, '.aider.conf.yml'), 'utf8'), `model: x\nread:\n  - ${JSON.stringify(guide)}\n`);
});

test('the install command: lists agents, installs into HOME or the repo, and refuses unknown agents', () => {
  const home = dir('cli-home');
  const repo = dir('cli-repo');
  execFileSync('git', ['-C', repo, 'init', '-q']);
  const run = (cwd, ...args) => {
    const r = spawnSync(process.execPath, [MAIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, XDG_STATE_HOME: path.join(home, 'state') } });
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

  // --refresh rewrites a file an earlier version wrote, and leaves an edited one alone
  const file = path.join(home, '.config', 'opencode', 'commands', `${NAME}.md`);
  const root = fileURLToPath(new URL('..', import.meta.url));
  const old = render('opencode', { command: `node "${stableHubDir(root)}/bin/main.js"`, version: '0.0.1', guide: 'old guide\n', project: false });
  fs.writeFileSync(file, old);
  const refreshed = run(repo, 'install', '--refresh');
  assert.equal(refreshed.code, 0, refreshed.out);
  assert.match(refreshed.out, new RegExp(`updated ${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.ok(fs.readFileSync(file, 'utf8').includes(fs.readFileSync(path.join(root, 'docs', 'agent-guide.md'), 'utf8')));
  fs.writeFileSync(file, old + 'mine\n');
  assert.match(run(repo, 'install', '--refresh').out, /left .* alone: it was edited/);
});

test('the Claude Code plugin: a local marketplace, a monitor running watch, and the skill without wait', async () => {
  const { pluginFiles, writePlugin } = await import('../lib/claude-plugin.js');
  const skill = render('claude-code', { ...at, project: false, plugin: true });
  assert.match(skill, /notification that starts with `crdesk:`/);
  assert.doesNotMatch(skill, /wait --cr <id>/);
  assert.match(skill, /x-crdesk-agent: \$CLAUDE_CODE_SESSION_ID/);
  assert.ok(skill.includes(at.guide));
  const files = pluginFiles({ command: main, version: '1.2.3', skill });
  const market = JSON.parse(files['.claude-plugin/marketplace.json']);
  assert.deepEqual(market.plugins.map((p) => [p.name, p.source]), [[NAME, './plugin']]);
  assert.equal(JSON.parse(files['plugin/.claude-plugin/plugin.json']).version, '1.2.3');
  assert.deepEqual(JSON.parse(files['plugin/monitors/monitors.json']).map((m) => m.command), [`${main} watch --agent "$CLAUDE_CODE_SESSION_ID"`]);
  assert.equal(files[`plugin/skills/${NAME}/SKILL.md`], skill);
  const where = dir('plugin');
  assert.equal(writePlugin(where, { command: main, version: '1.2.3', skill }), true);
  assert.equal(writePlugin(where, { command: main, version: '1.2.3', skill }), false, 'nothing changed');
  assert.equal(writePlugin(where, { command: main, version: '1.2.4', skill }), true);
});

test('install --refresh (run by update) replaces the old Claude Code skill with the plugin', { skip: process.platform === 'win32' && 'uses a shell script as claude' }, () => {
  const home = dir('switch-home');
  const bin = dir('switch-bin');
  const log = path.join(bin, 'calls');
  // a stand-in for claude: knows no marketplace or plugin yet, and accepts every command
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\necho "$*" >> "${log}"\ncase "$*" in *--json*) echo '[]';; esac\n`, { mode: 0o755 });
  const skill = path.join(home, AGENTS['claude-code'].global);
  fs.mkdirSync(path.dirname(skill), { recursive: true });
  fs.writeFileSync(skill, render('claude-code', { command: 'node old/main.js', version: '0.0.1', guide: 'old guide\n', project: false }));
  const r = spawnSync(process.execPath, [MAIN, 'install', '--refresh'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: home, USERPROFILE: home, XDG_STATE_HOME: path.join(home, 'state') } });
  const out = r.stdout + r.stderr;
  assert.equal(r.status, 0, out);
  assert.match(out, new RegExp(`installed the Claude Code plugin ${NAME}@${NAME}`));
  assert.match(out, /restart Claude Code/);
  assert.equal(fs.existsSync(skill), false, 'the old skill is gone');
  assert.ok(fs.existsSync(path.join(home, 'state', NAME, 'claude-code', 'plugin', 'monitors', 'monitors.json')));
  const calls = fs.readFileSync(log, 'utf8');
  assert.match(calls, /^plugin marketplace add /m);
  assert.match(calls, new RegExp(`^plugin install ${NAME}@${NAME}$`, 'm'));
});

test('the old Claude Code skill goes once the plugin is in, unless it was edited', async () => {
  const { removeOldSkill } = await import('../lib/claude-plugin.js');
  const write = (text) => {
    const file = path.join(dir('old-skill'), NAME, 'SKILL.md');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  };
  const ours = render('claude-code', { ...at, project: false });
  assert.equal(removeOldSkill(path.join(dir('none'), 'SKILL.md'), false), null);
  let file = write(ours);
  assert.match(removeOldSkill(file, false), /^removed /);
  assert.equal(fs.existsSync(file), false);
  file = write(`${ours}\nmy note\n`);
  assert.match(removeOldSkill(file, false), /still there \(edited\)/);
  assert.match(removeOldSkill(file, true), /^removed /);
  file = write('someone else\'s skill\n');
  assert.match(removeOldSkill(file, true), new RegExp(`not from ${NAME}`));
});

/*
 * What `uninstall` removes, worked out before anything is touched so it can be shown first, and
 * the parts of it that are plain files. Stopping the hub, the Claude Code plugin and the
 * executable are run by bin/main.js, which knows how it was started and installed.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, NAME, REF_PREFIX } from './name.js';

/**
 * The steps, in order, as { kind, path?, note? }:
 *   plugin    the Claude Code plugin and its marketplace, written in `pluginDir`
 *   file      an agent file `install` wrote and nobody edited
 *   kept      an agent file that was edited: left alone
 *   aider     the guide taken out of ~/.aider.conf.yml's read: list
 *   path      the executable's folder taken out of the Windows user PATH
 *   exe       the executable or install to remove (`install`: binary | homebrew | script)
 *   state     the state folder (hub settings, logs, the plugin's files)
 *   data      a repo's review data, with --purge
 *   note      something left for the owner to do
 * `installed` is findInstalled()'s answer; `install` is installKind()'s. `aiderConfig` is
 * ~/.aider.conf.yml, which `install aider` adds `aiderGuide` to. `userPath` is the Windows user
 * PATH (null elsewhere), which install.ps1 adds the executable's folder to.
 */
export function uninstallPlan({ installed, pluginDir, install, exe, hubDir, stateDir, repos, purge, aiderConfig, aiderGuide, userPath = null }) {
  const steps = [];
  if (fs.existsSync(pluginDir)) steps.push({ kind: 'plugin', path: pluginDir });
  for (const f of installed) steps.push(f.edited ? { kind: 'kept', path: f.file, note: 'you edited it' } : { kind: 'file', path: f.file });
  const aider = aiderConfig && fs.existsSync(aiderConfig) ? fs.readFileSync(aiderConfig, 'utf8') : '';
  // install writes the path quoted, so a Windows path's backslashes are doubled in the file
  if (aider.includes(aiderGuide) || aider.includes(JSON.stringify(aiderGuide))) {
    const kept = removeAiderRead(aider, aiderGuide);
    steps.push(kept === null
      ? { kind: 'note', path: aiderConfig, note: `remove ${aiderGuide} from its read: list` }
      : { kind: 'aider', path: aiderConfig, text: kept });
  }
  if (install === 'binary') {
    steps.push({ kind: 'exe', install, path: exe });
    const dir = path.dirname(exe);
    if (userPath?.split(';').some((p) => p.toLowerCase() === dir.toLowerCase())) steps.push({ kind: 'path', path: dir });
  }
  else if (install === 'homebrew') steps.push({ kind: 'exe', install, path: 'brew uninstall crdesk' });
  else if (install === 'script') steps.push({ kind: 'exe', install, path: hubDir });
  else steps.push({ kind: 'note', path: hubDir, note: install === 'git' ? 'a git clone: delete it yourself' : 'delete it yourself' });
  if (fs.existsSync(stateDir)) steps.push({ kind: 'state', path: stateDir });
  for (const repo of repos) {
    const data = path.join(repo, DATA_DIR);
    if (fs.existsSync(data)) steps.push(purge ? { kind: 'data', path: data } : { kind: 'kept', path: data, note: 'review data; --purge deletes it' });
  }
  return steps;
}

/**
 * `text` with `file` taken out of its `read:` list, the way install's addAiderRead() writes it; the `read:`
 * key goes too when nothing else is left in it. Null when `file` isn't there as an item of its own.
 */
export function removeAiderRead(text, file) {
  const item = JSON.stringify(file);
  const lines = text.split('\n');
  const at = lines.findIndex((l) => /^read:/.test(l));
  if (at === -1) return null;
  const rest = lines[at].slice(5).trim();
  if (rest === '') {
    let end = at + 1;
    while (end < lines.length && /^\s+-\s/.test(lines[end])) end++;
    const i = lines.findIndex((l, n) => n > at && n < end && l.trim() === `- ${item}`);
    if (i === -1) return null;
    lines.splice(i, 1);
    if (end - at === 2) lines.splice(at, 1);
    return lines.join('\n');
  }
  if (/^\[.*\]$/.test(rest)) {
    const items = rest.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
    if (!items.includes(item)) return null;
    const kept = items.filter((s) => s !== item);
    if (kept.length) lines[at] = `read: [${kept.join(', ')}]`;
    else lines.splice(at, 1);
    return lines.join('\n');
  }
  return null;
}

const LABEL = {
  plugin: 'remove the Claude Code plugin',
  file: 'delete',
  kept: 'keep',
  aider: 'take the guide out of the read: list in',
  path: 'take off your PATH',
  exe: 'remove',
  state: 'delete',
  data: 'delete',
  note: 'you:',
};

/** The plan as lines for the owner to read before saying yes. */
export function describePlan(steps) {
  return steps.map((s) => `  ${LABEL[s.kind]} ${s.path}${s.note ? ` (${s.note})` : ''}`).join('\n');
}

/** Deletes an agent file, and its folder too when that's crdesk's own (skills/NAME/) and now empty. */
export function removeAgentFile(file) {
  fs.rmSync(file, { force: true });
  const dir = path.dirname(file);
  if (path.basename(dir) !== NAME) return;
  try {
    fs.rmdirSync(dir);
  } catch {
    // something else is in it
  }
}

/**
 * Deletes a repo's review data: its data folder, the hidden refs that keep each revision's
 * commits, and the line `up` added to .git/info/exclude.
 */
export function purgeRepo(repo) {
  fs.rmSync(path.join(repo, DATA_DIR), { recursive: true, force: true });
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const refs = git('for-each-ref', '--format=%(refname)', `${REF_PREFIX}/`).split('\n').filter(Boolean);
    if (refs.length) execFileSync('git', ['-C', repo, 'update-ref', '--stdin'], { input: refs.map((r) => `delete ${r}`).join('\n') + '\n' });
    const exclude = path.resolve(repo, git('rev-parse', '--git-path', 'info/exclude').trim());
    const lines = fs.readFileSync(exclude, 'utf8').split('\n');
    const kept = lines.filter((l) => l.trim() !== `${DATA_DIR}/`);
    if (kept.length !== lines.length) fs.writeFileSync(exclude, kept.join('\n'));
  } catch {
    // not a git repo any more, or no exclude file: the data folder is gone, which is what matters
  }
}

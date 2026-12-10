import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR, EARLIER_PLACES, REF_PREFIX, STATE_DIR } from './name.js';

/*
 * Moves data saved under an earlier project name (lib/name.js) to the current name's places.
 * Nothing is overwritten: if the current place already exists, the earlier one is left as it is.
 */

/** The hub state folder. */
export function migrateState(earlier = EARLIER_PLACES.map((p) => p.stateDir), current = STATE_DIR) {
  for (const dir of earlier) {
    if (!fs.existsSync(dir) || fs.existsSync(current)) continue;
    fs.mkdirSync(path.dirname(current), { recursive: true });
    fs.renameSync(dir, current);
  }
}

/**
 * The npm command: if the hub folder is `npm link`ed under an earlier name, remove that link and
 * its command, then link the folder under the current name. A link under the earlier name that
 * points somewhere else is left alone.
 */
export function migrateCommand(hubDir, { prefix = npmGlobalPrefix(), run = runNpm } = {}) {
  if (!prefix) return;
  for (const earlier of EARLIER_PLACES) {
    // Linux and macOS: <prefix>/lib/node_modules and <prefix>/bin; Windows: <prefix>/node_modules
    // and command shims in <prefix> itself.
    const links = [path.join(prefix, 'lib', 'node_modules', earlier.name), path.join(prefix, 'node_modules', earlier.name)];
    const ours = links.filter((link) => realpath(link) === realpath(hubDir));
    if (ours.length === 0) continue;
    for (const link of ours) fs.unlinkSync(link);
    for (const bin of [path.join(prefix, 'bin', earlier.name), ...['', '.cmd', '.ps1'].map((ext) => path.join(prefix, earlier.name + ext))]) {
      const stat = fs.lstatSync(bin, { throwIfNoEntry: false });
      if (stat?.isFile() || stat?.isSymbolicLink()) fs.rmSync(bin);
    }
    run(['link'], hubDir);
  }
}

/**
 * The Claude Code skill, renamed from local-review to crdesk: a link at ~/.claude/skills/local-review
 * that points into this hub's skills/local-review is replaced by ~/.claude/skills/crdesk pointing at
 * skills/crdesk. Any other link or folder there is left alone.
 */
export function migrateSkill(hubDir, skillsDir = path.join(os.homedir(), '.claude', 'skills')) {
  const old = path.join(skillsDir, 'local-review');
  let target;
  try {
    target = path.resolve(skillsDir, fs.readlinkSync(old));
  } catch {
    return; // not there, or not a link
  }
  if (target !== path.join(path.resolve(hubDir), 'skills', 'local-review')) return;
  const current = path.join(skillsDir, 'crdesk');
  if (!fs.lstatSync(current, { throwIfNoEntry: false })) fs.symlinkSync(path.join(path.resolve(hubDir), 'skills', 'crdesk'), current);
  fs.unlinkSync(old);
}

function realpath(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

function npmGlobalPrefix() {
  try {
    return execFileSync('npm', ['prefix', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function runNpm(args, cwd) {
  execFileSync('npm', args, { cwd, stdio: 'ignore', shell: process.platform === 'win32' });
}

const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });

/** A repo's review data folder, its hidden refs and its git exclude line. */
export function migrateRepo(repo) {
  for (const earlier of EARLIER_PLACES) {
    const from = path.join(repo, earlier.dataDir);
    const to = path.join(repo, DATA_DIR);
    if (fs.existsSync(from) && !fs.existsSync(to)) fs.renameSync(from, to);

    // One transaction: every ref is copied to its new name and the old one deleted, or none is.
    const commands = [];
    for (const line of git(repo, 'for-each-ref', '--format=%(refname) %(objectname)', `${earlier.refPrefix}/`).split('\n')) {
      if (!line) continue;
      const [ref, commit] = line.split(' ');
      commands.push(`create ${REF_PREFIX}${ref.slice(earlier.refPrefix.length)} ${commit}`, `delete ${ref} ${commit}`);
    }
    if (commands.length) {
      try {
        execFileSync('git', ['-C', repo, 'update-ref', '--stdin'], { input: commands.join('\n') + '\n', stdio: ['pipe', 'ignore', 'ignore'] });
      } catch {
        // Some new ref already exists: leave the earlier refs where they are.
      }
    }

    // The earlier exclude line stays while its folder does, so git keeps ignoring it.
    const exclude = path.resolve(repo, git(repo, 'rev-parse', '--git-path', 'info/exclude').trim());
    if (fs.existsSync(from) || !fs.existsSync(exclude)) continue;
    const lines = fs.readFileSync(exclude, 'utf8').split('\n');
    if (!lines.includes(`${earlier.dataDir}/`)) continue;
    const kept = lines.filter((l) => l !== `${earlier.dataDir}/`);
    const updated = lines.includes(`${DATA_DIR}/`) ? kept : lines.map((l) => (l === `${earlier.dataDir}/` ? `${DATA_DIR}/` : l));
    fs.writeFileSync(exclude, updated.join('\n'));
  }
}

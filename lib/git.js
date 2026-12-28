/*
 * The few git commands the store needs. Every command runs in the reviewed repo (-C), with
 * user input passed after --end-of-options so a ref can never be read as a git option.
 */
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const MAX_BUFFER = 50 * 1024 * 1024;

export class GitError extends Error {}

async function git(repo, args) {
  try {
    const { stdout } = await run('git', ['-C', repo, ...args], { maxBuffer: MAX_BUFFER, encoding: 'utf8' });
    return stdout;
  } catch (err) {
    throw new GitError((err.stderr || err.message).trim());
  }
}

/** The top folder of the git work tree containing `dir`, as a path for this OS; null if it isn't in one. */
export async function repoRoot(dir) {
  try {
    return path.resolve((await git(dir, ['rev-parse', '--show-toplevel'])).trim());
  } catch {
    return null;
  }
}

/** Full commit id for a branch, tag or commit; null if it doesn't name a commit. */
export async function resolveCommit(repo, ref) {
  if (typeof ref !== 'string' || ref === '' || ref.startsWith('-')) return null;
  try {
    return (await git(repo, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`])).trim();
  } catch {
    return null;
  }
}

/** True if `ancestor` is reachable from `commit`. */
export async function isAncestor(repo, ancestor, commit) {
  try {
    await git(repo, ['merge-base', '--is-ancestor', '--end-of-options', ancestor, commit]);
    return true;
  } catch {
    return false;
  }
}

/** The same diff diffx shows (no colour, no external diff tools). */
export function diff(repo, base, head) {
  return git(repo, ['diff', '--no-ext-diff', '--no-color', '--end-of-options', base, head]);
}

/** One file's changes from `from` to `to` with no context lines, for following line numbers. */
export function fileDiff(repo, from, to, file) {
  return git(repo, ['diff', '--no-ext-diff', '--no-color', '-U0', '--end-of-options', from, to, '--', file]);
}

/**
 * The patch-id of a diff (git patch-id --stable): the same for two diffs that make the same
 * changes, whatever their line numbers or blob ids. Empty for a diff with no changes.
 */
export function patchId(repo, patch) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-C', repo, 'patch-id', '--stable'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => reject(new GitError(e.message)));
    child.on('close', (code) => (code === 0 ? resolve(out.split(' ')[0].trim()) : reject(new GitError(err.trim() || `git patch-id exited ${code}`))));
    child.stdin.end(patch);
  });
}

/** Files changed, lines added and removed between two commits. */
export async function diffStat(repo, base, head) {
  const out = await git(repo, ['diff', '--no-ext-diff', '--numstat', '--end-of-options', base, head]);
  let files = 0, additions = 0, deletions = 0;
  for (const line of out.split('\n')) {
    if (!line) continue;
    const [a, d] = line.split('\t');
    files += 1;
    additions += Number(a) || 0; // binary files show "-"
    deletions += Number(d) || 0;
  }
  return { files, additions, deletions };
}

/**
 * Replays `oldBase..oldHead` onto `newBase`; conflicting files keep `oldHead`'s content.
 * Returns { commit, conflicts }, or null if git can't merge (older than 2.40).
 */
export async function replayOnto(repo, oldBase, oldHead, newBase) {
  let out;
  let clean = true;
  try {
    out = await run('git', ['-C', repo, 'merge-tree', '--write-tree', '--name-only', '--no-messages', `--merge-base=${oldBase}`, '--end-of-options', newBase, oldHead], { encoding: 'utf8', maxBuffer: MAX_BUFFER });
  } catch (err) {
    if (err.code !== 1 || !err.stdout) return null; // exit 1 = conflicts, with the tree written
    out = err;
    clean = false;
  }
  const [tree, ...rest] = out.stdout.split('\n');
  const conflicts = clean ? [] : [...new Set(rest.filter(Boolean))];
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'crdesk', GIT_AUTHOR_EMAIL: 'crdesk@localhost',
    GIT_COMMITTER_NAME: 'crdesk', GIT_COMMITTER_EMAIL: 'crdesk@localhost',
  };
  let finalTree = tree.trim();
  if (conflicts.length) {
    const index = path.join(os.tmpdir(), `crdesk-replay-${process.pid}-${Date.now()}`);
    const withIndex = { ...env, GIT_INDEX_FILE: index };
    try {
      await run('git', ['-C', repo, 'read-tree', finalTree], { env: withIndex });
      for (const file of conflicts) {
        const entry = (await git(repo, ['ls-tree', '--end-of-options', oldHead, '--', file])).trim();
        const [mode, , oid] = entry.split(/\s+/);
        const args = entry
          ? ['update-index', '--add', '--cacheinfo', `${mode},${oid},${file}`]
          : ['update-index', '--force-remove', '--', file];
        await run('git', ['-C', repo, ...args], { env: withIndex });
      }
      finalTree = (await run('git', ['-C', repo, 'write-tree'], { env: withIndex, encoding: 'utf8' })).stdout.trim();
    } catch (err) {
      throw new GitError((err.stderr || err.message).trim());
    } finally {
      fs.rmSync(index, { force: true });
    }
  }
  try {
    const { stdout } = await run('git', ['-C', repo, 'commit-tree', '--no-gpg-sign', finalTree, '-p', newBase, '-m', 'replayed revision'], { env, encoding: 'utf8' });
    return { commit: stdout.trim(), conflicts };
  } catch (err) {
    throw new GitError((err.stderr || err.message).trim());
  }
}

/** Point a ref at a commit (creates or moves it). */
export async function updateRef(repo, ref, commit) {
  await git(repo, ['update-ref', '--end-of-options', ref, commit]);
}

/**
 * Local branches whose history contains `commit`: branches with it at their tip first, then the
 * others in git's order. Empty if none (e.g. its branch was deleted).
 */
export async function branchesContaining(repo, commit) {
  try {
    const out = await git(repo, ['branch', `--contains=${commit}`, '--format=%(objectname) %(refname:short)']);
    const rows = out.split('\n').filter(Boolean).map((l) => l.split(' '));
    return [...rows.filter(([oid]) => oid === commit), ...rows.filter(([oid]) => oid !== commit)].map(([, name]) => name);
  } catch {
    return [];
  }
}


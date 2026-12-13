/*
 * The few git commands the store needs. Every command runs in the reviewed repo (-C), with
 * user input passed after --end-of-options so a ref can never be read as a git option.
 */
import { execFile, spawn } from 'node:child_process';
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
    await git(repo, ['merge-base', '--is-ancestor', ancestor, commit]);
    return true;
  } catch {
    return false;
  }
}

/** The same diff diffx shows (no colour, no external diff tools). */
export function diff(repo, base, head) {
  return git(repo, ['diff', '--no-ext-diff', '--no-color', base, head]);
}

/** One file's changes from `from` to `to` with no context lines, for following line numbers. */
export function fileDiff(repo, from, to, file) {
  return git(repo, ['diff', '--no-ext-diff', '--no-color', '-U0', from, to, '--', file]);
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
  const out = await git(repo, ['diff', '--no-ext-diff', '--numstat', base, head]);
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

/** Point a ref at a commit (creates or moves it). */
export async function updateRef(repo, ref, commit) {
  await git(repo, ['update-ref', ref, commit]);
}

/**
 * Local branches whose history contains `commit`: branches with it at their tip first, then the
 * others in git's order. Empty if none (e.g. its branch was deleted).
 */
export async function branchesContaining(repo, commit) {
  try {
    const out = await git(repo, ['branch', '--contains', commit, '--format=%(objectname) %(refname:short)']);
    const rows = out.split('\n').filter(Boolean).map((l) => l.split(' '));
    return [...rows.filter(([oid]) => oid === commit), ...rows.filter(([oid]) => oid !== commit)].map(([, name]) => name);
  } catch {
    return [];
  }
}


// Is a newer release of the hub out on GitHub? Asks gh at most hourly; any failure means no.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { SEA, self } from './self.js';

const run = promisify(execFile);
const HOUR = 60 * 60 * 1000;

export function isNewer(a, b) {
  const parts = (v) => String(v).replace(/^v/, '').split(/[.-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

export function githubSlug(url) {
  const m = String(url).trim().match(/github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

/**
 * How this copy of the hub was installed: 'git' (a clone; update pulls), 'homebrew' (update runs
 * brew upgrade), 'script' (by install.sh, which leaves .install.json; update runs it again), or
 * 'other' (it can't update itself; so is the single executable).
 */
export function installKind(hubDir) {
  if (SEA) return 'other';
  if (fs.existsSync(path.join(hubDir, '.git'))) return 'git';
  if (/[\\/]Cellar[\\/]crdesk[\\/]/.test(path.resolve(hubDir))) return 'homebrew';
  if (fs.existsSync(path.join(hubDir, '.install.json'))) return 'script';
  return 'other';
}

// The hub's GitHub repo: its git remote in a clone, else package.json's "repository".
async function repoSlug(hubDir) {
  if (installKind(hubDir) === 'git') {
    const { stdout } = await run('git', ['-C', hubDir, 'remote', 'get-url', 'origin']);
    return githubSlug(stdout);
  }
  const { repository } = JSON.parse(fs.readFileSync(path.join(hubDir, 'package.json'), 'utf8'));
  return githubSlug(typeof repository === 'string' ? repository : repository?.url ?? '');
}

// Through gh first (it can see private repos), else GitHub's public API.
async function latestRelease(hubDir) {
  const slug = await repoSlug(hubDir);
  if (!slug) return null;
  let release;
  try {
    const { stdout } = await run('gh', ['api', `repos/${slug}/releases/latest`, '--jq', '{tag: .tag_name, url: .html_url}'], { timeout: 15000 });
    release = JSON.parse(stdout);
  } catch {
    const res = await fetch(`https://api.github.com/repos/${slug}/releases/latest`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const body = await res.json();
    release = { tag: body.tag_name, url: body.html_url };
  }
  return typeof release.tag === 'string' ? release : null;
}

export function updateChecker(hubDir, { fetchLatest = latestRelease, now = Date.now } = {}) {
  const current = JSON.parse(fs.readFileSync(path.join(hubDir, 'package.json'), 'utf8')).version;
  let checkedAt = -Infinity;
  let pending = Promise.resolve(null);
  return async () => {
    if (now() - checkedAt >= HOUR) {
      checkedAt = now();
      pending = fetchLatest(hubDir).catch(() => null);
    }
    const latest = await pending;
    return {
      current,
      canUpdate: installKind(hubDir) !== 'other',
      latest: latest?.tag ?? null,
      url: latest?.url ?? null,
      newer: latest ? isNewer(latest.tag, current) : false,
    };
  };
}

// Runs `update` detached, so it outlives the hub it restarts.
export function updateStarter(hubDir, port, logFile) {
  return () => {
    const kind = installKind(hubDir);
    if (kind === 'other') return { status: 409, body: { error: "this copy of the hub can't update itself; update it the way you installed it" } };
    if (kind === 'git') {
      const dirty = execFileSync('git', ['-C', hubDir, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim();
      if (dirty) return { status: 409, body: { error: `${hubDir} has uncommitted changes, so it can't update` } };
      try {
        execFileSync('git', ['-C', hubDir, 'rev-parse', '--abbrev-ref', '@{upstream}'], { stdio: 'ignore' });
      } catch {
        return { status: 409, body: { error: `${hubDir} is on a branch with no upstream to pull from` } };
      }
    }
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    const log = fs.openSync(logFile, 'w');
    const [file, args] = self('update', '--port', String(port));
    spawn(file, args, {
      cwd: SEA ? os.homedir() : hubDir, // the single executable's files aren't a real folder
      detached: true,
      windowsHide: true,
      stdio: ['ignore', log, log],
    }).unref();
    fs.closeSync(log);
    return { status: 202, body: { started: true } };
  };
}

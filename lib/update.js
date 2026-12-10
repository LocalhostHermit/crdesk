// Is a newer release of the hub out on GitHub? Asks gh at most hourly; any failure means no.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';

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

async function latestRelease(hubDir) {
  const { stdout: remote } = await run('git', ['-C', hubDir, 'remote', 'get-url', 'origin']);
  const slug = githubSlug(remote);
  if (!slug) return null;
  const { stdout } = await run('gh', ['api', `repos/${slug}/releases/latest`, '--jq', '{tag: .tag_name, url: .html_url}'], { timeout: 15000 });
  const { tag, url } = JSON.parse(stdout);
  return typeof tag === 'string' ? { tag, url } : null;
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
      latest: latest?.tag ?? null,
      url: latest?.url ?? null,
      newer: latest ? isNewer(latest.tag, current) : false,
    };
  };
}

// Runs `update` detached, so it outlives the hub it restarts.
export function updateStarter(hubDir, port, logFile) {
  return () => {
    const dirty = execFileSync('git', ['-C', hubDir, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim();
    if (dirty) return { status: 409, body: { error: `${hubDir} has uncommitted changes, so it can't update` } };
    try {
      execFileSync('git', ['-C', hubDir, 'rev-parse', '--abbrev-ref', '@{upstream}'], { stdio: 'ignore' });
    } catch {
      return { status: 409, body: { error: `${hubDir} is on a branch with no upstream to pull from` } };
    }
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    const log = fs.openSync(logFile, 'w');
    spawn(process.execPath, [path.join(hubDir, 'bin', 'main.js'), 'update', '--port', String(port)], {
      cwd: hubDir,
      detached: true,
      stdio: ['ignore', log, log],
    }).unref();
    fs.closeSync(log);
    return { status: 202, body: { started: true } };
  };
}

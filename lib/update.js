// Is a newer release of the hub out on GitHub? Asks gh at most hourly; any failure means no.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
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

// Is a newer release of the hub out on GitHub? Asks gh at most hourly; any failure means no.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { SEA, self } from './self.js';

const run = promisify(execFile);
const HOUR = 60 * 60 * 1000;
const RETRY_AFTER_FAILURE = 5 * 60 * 1000;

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
 * How this copy of the hub was installed: 'binary' (the single executable; update replaces it with
 * the release's), 'git' (a clone; update pulls), 'homebrew' (the executable, or before 0.4.0 a
 * folder, installed by Homebrew; update runs brew upgrade), 'script'
 * (a folder from install.sh before 0.4.0, which left .install.json; update runs this version's
 * install.sh, which installs the executable), or 'other' (it can't update itself).
 */
export function installKind(hubDir, { sea = SEA, exe = process.execPath } = {}) {
  if (sea) return /[\\/]Cellar[\\/]crdesk[\\/]/.test(exe) ? 'homebrew' : 'binary';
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

/** The end of a release file's name for this system, like linux-x64 or windows-arm64.exe; null if there's none. */
export function releaseTarget(platform = process.platform, arch = process.arch) {
  const os = { darwin: 'macos', linux: 'linux', win32: 'windows' }[platform];
  if (!os || !['x64', 'arm64'].includes(arch)) return null;
  return `${os}-${arch}${platform === 'win32' ? '.exe' : ''}`;
}

/**
 * Replaces the executable `exe` with the latest release's, if that's newer than this version:
 * downloads it next to `exe`, checks it against the SHA-256 GitHub publishes, and renames it into
 * place. On Windows a running .exe can't be overwritten but can be renamed, so the old one moves to
 * `<exe>.old` first (removeOldExecutable deletes it later). Returns the new version, or null if
 * this one is the latest. `api` is GitHub's API, or another server with it, for tests.
 */
export async function replaceExecutable(hubDir, exe, { api = process.env.CRDESK_API || 'https://api.github.com', platform = process.platform, arch = process.arch } = {}) {
  const current = JSON.parse(fs.readFileSync(path.join(hubDir, 'package.json'), 'utf8')).version;
  const slug = await repoSlug(hubDir);
  const target = releaseTarget(platform, arch);
  if (!slug || !target) throw new Error(`no ${slug ? 'release file' : 'GitHub repo'} for this system`);
  const get = async (url) => {
    const res = await fetch(url, { headers: { 'user-agent': 'crdesk-update' }, signal: AbortSignal.timeout(300_000) });
    if (!res.ok) throw new Error(`${url}: ${res.status} ${res.statusText}`);
    return res;
  };
  const release = await (await get(`${api}/repos/${slug}/releases/latest`)).json();
  const version = String(release.tag_name).replace(/^v/, '');
  if (!isNewer(version, current)) return null;
  const name = `crdesk-${version}-${target}`;
  const asset = (release.assets ?? []).find((a) => a.name === name);
  if (!asset || !/^sha256:[0-9a-f]{64}$/.test(asset.digest ?? '')) throw new Error(`crdesk ${version} has no ${name} with a checksum`);

  const bytes = Buffer.from(await (await get(asset.browser_download_url)).arrayBuffer());
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== asset.digest.slice(7)) {
    throw new Error("the download's checksum doesn't match the release");
  }
  const next = `${exe}.new`;
  fs.writeFileSync(next, bytes, { mode: 0o755 });
  if (platform === 'win32') {
    fs.rmSync(`${exe}.old`, { force: true });
    fs.renameSync(exe, `${exe}.old`);
  }
  fs.renameSync(next, exe);
  return version;
}

/** Deletes the executable an update on Windows moved aside, once nothing runs it. */
export function removeOldExecutable(exe = process.execPath) {
  try {
    fs.rmSync(`${exe}.old`, { force: true });
  } catch {
    // the update that renamed it is still running; a later start removes it
  }
}

export function updateChecker(hubDir, { fetchLatest = latestRelease, now = Date.now } = {}) {
  const current = JSON.parse(fs.readFileSync(path.join(hubDir, 'package.json'), 'utf8')).version;
  let checkedAt = -Infinity;
  let keepFor = HOUR;
  let pending = Promise.resolve(null);
  return async () => {
    if (now() - checkedAt >= keepFor) {
      checkedAt = now();
      keepFor = HOUR;
      pending = fetchLatest(hubDir).catch(() => {
        keepFor = RETRY_AFTER_FAILURE;
        return null;
      });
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

const lastLine = (text) => String(text ?? '').trim().split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? '';

function runBrew(brew, args) {
  const r = spawnSync(brew, args, { stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8' });
  if (r.stderr) process.stderr.write(r.stderr);
  return { status: r.error ? 1 : r.status, stderr: r.stderr || r.error?.message || '' };
}

/**
 * Runs `brew upgrade <name>` and throws an Error with brew's last error line if it fails.
 * Homebrew 6 won't upgrade a formula from an untrusted tap, and installs from before Homebrew 6
 * are untrusted. On that error it trusts this one formula and upgrades again.
 */
export function brewUpgrade(brew, name, { run = runBrew, log = console.log } = {}) {
  let r = run(brew, ['upgrade', name]);
  const untrusted = r.status !== 0 && r.stderr.match(/formula (\S+\/\S+\/\S+) from untrusted tap/);
  if (untrusted) {
    const formula = untrusted[1];
    log(`Homebrew won't upgrade ${formula} until you trust it. Trusting this formula only, then upgrading again.`);
    const t = run(brew, ['trust', '--formula', formula]);
    if (t.status !== 0) throw new Error(`brew trust --formula ${formula} failed: ${lastLine(t.stderr) || `exit ${t.status}`}`);
    r = run(brew, ['upgrade', name]);
  }
  if (r.status !== 0) throw new Error(`brew upgrade ${name} failed: ${lastLine(r.stderr) || `exit ${r.status}`}`);
}

/**
 * Runs `update` detached, so it keeps running when it restarts the hub. If the update fails,
 * failure() returns the last line of its log until the next start.
 */
export function updateStarter(hubDir, port, logFile, { command = self('update', '--port', String(port)) } = {}) {
  let failure = null;
  const start = () => {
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
    failure = null;
    const [file, args] = command;
    const child = spawn(file, args, {
      cwd: SEA ? os.homedir() : hubDir, // the single executable's files aren't a real folder
      detached: true,
      windowsHide: true,
      stdio: ['ignore', log, log],
    });
    fs.closeSync(log);
    const failed = (fallback) => {
      let last = '';
      try {
        last = lastLine(fs.readFileSync(logFile, 'utf8'));
      } catch {}
      failure = last || fallback;
    };
    child.on('error', (err) => failed(err.message));
    child.on('exit', (code, signal) => {
      if (code !== 0) failed(signal ? `the update was stopped (${signal})` : `the update exited with ${code}`);
    });
    child.unref();
    return { status: 202, body: { started: true } };
  };
  start.failure = () => failure;
  return start;
}

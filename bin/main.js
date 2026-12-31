#!/usr/bin/env node
/*
 * Start, stop and inspect the hub. One hub serves every repo, on one port. The commands and
 * options are in USAGE below (printed by --help).
 *
 * State, outside any repo, in STATE_DIR: hub.json (pid, port, tailnet), hub.log, repos.json (the
 * repos to serve, so a restarted hub serves them all again).
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_PORT } from '../lib/config.js';
import { decisions, watch } from '../lib/decisions.js';
import { repoRoot } from '../lib/git.js';
import { migrateState } from '../lib/migrate.js';
import { DATA_DIR, NAME, STATE_DIR } from '../lib/name.js';
import { AGENTS, findInstalled, install, refresh, render, stableHubDir } from '../lib/install.js';
import { PLUGIN_ID, PluginError, notOnPath, registerPlugin, removeOldSkill, writePlugin } from '../lib/claude-plugin.js';
import { describePlan, purgeRepo, removeAgentFile, uninstallPlan } from '../lib/uninstall.js';
import { brewUpgrade, installKind, removeOldExecutable, replaceExecutable } from '../lib/update.js';
import { GUIDE_COPY, serve } from '../lib/serve.js';
import { TELEMETRY_FILE, firstNotice, offBecause, setOff } from '../lib/telemetry.js';
import { OWN_DIR, SEA, agentCommand, self } from '../lib/self.js';

const HUB_DIR = OWN_DIR;
migrateState();
if (SEA && process.platform === 'win32') removeOldExecutable();
// `serve` runs the hub in this process and takes its own options (--repo more than once)
const serving = process.argv[2] === 'serve';
if (serving) await serve(process.argv.slice(3));
const STATE = path.join(STATE_DIR, 'hub.json');
const REPOS = path.join(STATE_DIR, 'repos.json');
const LOG = path.join(STATE_DIR, 'hub.log');

const USAGE = `Usage: ${NAME} <command> [options]

Local code review: one hub on 127.0.0.1 serves the change requests (CRs) of every repo you add.

Commands:
  start    Start the hub with the repos it already serves, adding none, and print the links.
  stop     Stop the hub, and its tailnet share if it has one. The repos' review data stays.
  up       Start the hub if it isn't running, add the repo you're in, and print the links.
           Outside a git repo it does what start does.
  down     Stop serving the repo (its review data stays). The hub stops when none is left.
           With --all it does what stop does.
  status   Is the hub running, on which port, and which repos it serves.
  wait     Wait for the owner's decision on a CR: exits 10 when approved, 11 when changes
           are requested or the owner sends more comments, 12 when the CR is cancelled,
           13 when the owner writes in the CR's chat, 1 on error.
  watch    Print a line each time the owner approves a CR of the repo, requests changes,
           sends more comments, writes in a CR's chat or cancels a CR, until stopped. Waits for the hub and the repo
           to be served, and reconnects when the hub restarts. Agent plugins run it in the background.
           With --agent, only for the CRs that agent session works on.
  update   Update the hub and restart it if it's running. A git clone pulls its current
           branch (fast-forward only) and rebuilds; a Homebrew install runs brew upgrade.
           Then it rewrites the agent files it installed, except ones you edited.
  serve    Run the hub in the foreground (up runs it in the background), for each --repo
           given.
  guide    Print the guide for coding agents: how to create CRs, read comments, reply and
           wait for the owner.
  uninstall
           Remove crdesk from this computer: stop the hub, remove the Claude Code plugin,
           the agent files it installed that you haven't edited, the guide in Aider's config,
           its state folder and the executable (brew uninstall for Homebrew; on Windows its
           folder also comes off your PATH). Lists what it will remove and asks first.
           Each repo's review data stays unless you pass --purge.
  telemetry [on | off]
           Show whether the daily ping that counts active installs is on, or turn it on
           or off. It sends a random install id, the version, OS and CPU type, nothing
           else; DO_NOT_TRACK=1 also turns it off.
  install AGENT
           Teach a coding agent to use the hub: writes its skill, command or rules file,
           for every project (in your home folder) or, with --project, for the repo you're
           in. Run it without AGENT for the list.
  help     Show this help.

Options:
  --repo DIR     the repo (any folder inside it); default: the git repo you're in
                 (up, down, wait, watch; serve takes it once per repo)
  --port N       the hub's port; default ${DEFAULT_PORT}
  --tailnet      also share the hub and its preview port on your tailnet with tailscale serve
                 (start, up)
  --all          stop the hub and every repo, like stop (down)
  --cr NNN       the CR to wait for, e.g. 017 (wait, required)
  --agent ID     the agent session whose CRs to watch: the ID it sends in X-Crdesk-Agent
                 (watch)
  --project      install for the repo you're in, not for every project (install)
  --force        replace a different or edited file that's in the way (install)
  --yes, -y      don't ask before removing (uninstall)
  --purge        also delete each repo's review data and hidden refs (uninstall)
  --refresh      rewrite the agent files crdesk installed that are out of date, except
                 ones you edited, and switch an old Claude Code skill to the plugin
                 (install, without AGENT)
  -v, --version  print the version
  -h, --help     show this help

Examples:
  ${NAME} up --tailnet
  ${NAME} wait --cr 017
  ${NAME} down --all
  ${NAME} install claude-code
`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

let values, positionals;
try {
  ({ values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      repo: { type: 'string' },
      port: { type: 'string' },
      tailnet: { type: 'boolean', default: false },
      all: { type: 'boolean', default: false },
      cr: { type: 'string' },
      agent: { type: 'string' },
      project: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      refresh: { type: 'boolean', default: false },
      yes: { type: 'boolean', short: 'y', default: false },
      purge: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  }));
} catch (err) {
  fail(`${err.message}\nRun "${NAME} --help" for usage.`);
}

const readJsonFile = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};
const writeJsonFile = (file, data) => {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(`${file}.tmp`, file);
};

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The running hub: { port, pid?, tailnet?, repos } if one answers, else null. */
async function running(port) {
  const state = readJsonFile(STATE, null);
  const at = port ?? state?.port ?? DEFAULT_PORT;
  try {
    const res = await fetch(`http://127.0.0.1:${at}/api/repos`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    const ours = state?.port === at && alive(state.pid);
    return { port: at, pid: ours ? state.pid : null, tailnet: ours && state.tailnet, repos: await res.json() };
  } catch {
    return null;
  }
}

async function call(port, method, body) {
  const res = await fetch(`http://127.0.0.1:${port}/api/repos`, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

// The repo named by --repo, or the one the current folder is in; null when there's neither.
async function findRepo() {
  const root = await repoRoot(path.resolve(values.repo ?? '.'));
  if (!root && values.repo) fail(`not a git repository: ${values.repo}`);
  return root;
}

// Like findRepo, for commands that can't run without a repo (down, wait).
async function requireRepo() {
  return (await findRepo()) ?? fail('not inside a git repository: run this in one, or pass --repo DIR');
}

function tailnetHost() {
  try {
    return JSON.parse(execFileSync('tailscale', ['status', '--self', '--json'], { encoding: 'utf8' })).Self.DNSName.replace(/\.$/, '');
  } catch {
    return null;
  }
}

function printLinks(hub) {
  const host = hub.tailnet ? tailnetHost() : null;
  const links = (suffix) => `http://127.0.0.1:${hub.port}${suffix}` + (host ? `  (tailnet: http://${host}:${hub.port}${suffix})` : '');
  console.log(`${NAME} on port ${hub.port}${hub.pid ? `, pid ${hub.pid}` : ''}`);
  console.log(`  home   ${links('/')}`);
  for (const r of hub.repos) console.log(`  ${r.key.padEnd(6)} ${links(r.url)}  ${r.path}`);
}

/** Make git ignore the repo's data folder, in .git/info/exclude (never committed). */
function ignoreDataDir(repo) {
  const exclude = path.resolve(repo, execFileSync('git', ['-C', repo, 'rev-parse', '--git-path', 'info/exclude'], { encoding: 'utf8' }).trim());
  const line = `${DATA_DIR}/`;
  const current = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
  if (current.split('\n').includes(line)) return;
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  fs.appendFileSync(exclude, `${current && !current.endsWith('\n') ? '\n' : ''}${line}\n`);
}

async function up({ addRepo = true } = {}) {
  const repo = addRepo ? await findRepo() : null;
  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) fail(`--port must be 1 to 65535, got "${values.port}"`);

  if (repo) {
    ignoreDataDir(repo);
    const list = readJsonFile(REPOS, []);
    if (!list.includes(repo)) writeJsonFile(REPOS, [...list, repo]);
  }

  let hub = await running(port);
  if (hub) {
    if (repo) await call(hub.port, 'POST', { path: repo });
  } else {
    if (!SEA && !fs.existsSync(path.join(HUB_DIR, 'diffx', 'dist', 'server.mjs'))) {
      console.log('building diffx (first run)...');
      execFileSync('npm', ['--prefix', HUB_DIR, 'run', 'build:diffx'], { stdio: 'inherit' });
    }
    const repos = [];
    for (const r of readJsonFile(REPOS, [])) {
      if (await repoRoot(r)) repos.push(r);
      else console.log(`skipping ${r}: no longer a git repository`);
    }
    writeJsonFile(REPOS, repos);
    const at = port ?? DEFAULT_PORT;
    fs.mkdirSync(STATE_DIR, { recursive: true });
    const log = fs.openSync(LOG, 'a');
    const [file, args] = self('serve', '--port', String(at), ...repos.flatMap((r) => ['--repo', r]));
    const child = spawn(file, args, { detached: true, windowsHide: true, stdio: ['ignore', log, log] });
    child.unref();
    writeJsonFile(STATE, { pid: child.pid, port: at, tailnet: false, startedAt: new Date().toISOString() });
    for (let i = 0; i < 50 && !(hub = await running(at)); i++) {
      if (!alive(child.pid)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!hub) fail(`the hub didn't start; see ${LOG}`);
  }

  if (values.tailnet && !hub.tailnet) {
    if (!hub.pid) fail(`the hub on port ${hub.port} wasn't started by "up"; expose it yourself with tailscale serve`);
    // the hub, and its preview port (lib/preview.js)
    for (const port of [hub.port, hub.port + 1]) {
      execFileSync('tailscale', ['serve', '--bg', `--http=${port}`, `http://127.0.0.1:${port}`], { stdio: 'ignore' });
    }
    writeJsonFile(STATE, { ...readJsonFile(STATE, {}), tailnet: true });
  }
  printLinks(await running(hub.port));
  const notice = firstNotice();
  if (notice) console.log(notice);
  for (const f of findInstalled(agentFiles())) {
    if (f.current) continue;
    console.log(f.edited
      ? `note: ${f.file} was edited, so ${NAME} doesn't update it; "${NAME} install ${f.agent}${f.project ? ' --project' : ''} --force" replaces it`
      : `note: ${f.file} is from ${NAME} ${f.version} and out of date; "${NAME} install --refresh" updates it`);
  }
}

async function stopHub(hub) {
  if (!hub.pid) fail(`the hub on port ${hub.port} wasn't started by "up"; stop it yourself`);
  if (hub.tailnet) {
    for (const port of [hub.port, hub.port + 1]) {
      try {
        execFileSync('tailscale', ['serve', `--http=${port}`, 'off'], { stdio: 'ignore' });
      } catch {
        // a hub shared before previews had no share for its preview port
      }
    }
  }
  process.kill(hub.pid);
  for (let i = 0; i < 50 && alive(hub.pid); i++) await new Promise((r) => setTimeout(r, 100));
  fs.rmSync(STATE, { force: true });
  console.log(`${NAME} stopped (port ${hub.port})`);
}

/** `start`: the hub with the repos it already serves. */
function start() {
  return up({ addRepo: false });
}

/** `stop`: the whole hub, whichever repo you're in. */
async function stop() {
  const hub = await running(values.port === undefined ? undefined : Number(values.port));
  if (!hub) return console.log(`${NAME} is not running`);
  return stopHub(hub);
}

async function down() {
  const hub = await running(values.port === undefined ? undefined : Number(values.port));
  if (values.all) return stop();
  const repo = await requireRepo();
  writeJsonFile(REPOS, readJsonFile(REPOS, []).filter((r) => r !== repo));
  if (!hub) return console.log(`${NAME} is not running; ${repo} won't be served next time`);
  const removed = await call(hub.port, 'DELETE', { path: repo });
  console.log(removed.status === 200 ? `stopped serving ${repo}` : `${repo} wasn't being served`);
  if (hub.repos.filter((r) => r.path !== repo).length === 0) await stopHub(hub);
}

const hubGit = (...args) =>
  execFileSync('git', ['-C', HUB_DIR, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

// Bring the hub up to date the way it was installed, and restart it if "up" started it.
async function update() {
  const kind = installKind(HUB_DIR);
  if (kind === 'binary') return binaryUpdate();
  if (kind === 'homebrew') return brewUpdate();
  if (kind === 'script') return scriptUpdate();
  if (kind === 'other') fail(`${SEA ? process.execPath : path.resolve(HUB_DIR)} can't update itself: update it the way you installed it`);
  const branch = branchToPull();
  const before = hubGit('rev-parse', 'HEAD');
  pull(branch);
  const built = fs.existsSync(path.join(HUB_DIR, 'diffx', 'dist', 'server.mjs'));
  if (hubGit('rev-parse', 'HEAD') === before && built) return console.log('already up to date');

  console.log('building...');
  execFileSync('npm', ['--prefix', HUB_DIR, 'run', 'build:diffx'], { stdio: 'inherit' });
  refreshAgentFiles();
  await restartHub();
}

// The hub folder's branch; fails if there are local changes or no upstream to pull from.
function branchToPull() {
  const dir = path.resolve(HUB_DIR);
  if (hubGit('status', '--porcelain', '--untracked-files=no')) fail(`${dir} has uncommitted changes: commit or stash them first`);
  const branch = hubGit('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch === 'HEAD') fail(`${dir} isn't on a branch: check one out first`);
  try {
    hubGit('rev-parse', '@{upstream}');
  } catch {
    fail(`${branch} has no upstream branch to pull from. Set one, for example:
  git -C ${dir} branch --set-upstream-to=origin/${branch}`);
  }
  return branch;
}

function pull(branch) {
  console.log(`pulling ${branch}...`);
  try {
    execFileSync('git', ['-C', HUB_DIR, 'pull', '--ff-only'], { stdio: 'inherit' });
  } catch {
    fail(`git pull --ff-only failed. If ${branch} was rewritten on the remote, this takes the remote's
version and drops your local commits on ${branch}:
  git -C ${path.resolve(HUB_DIR)} reset --hard @{upstream}`);
  }
}

// Homebrew: upgrade the formula, then restart the hub with the new version's command.
async function brewUpdate() {
  const prefix = (SEA ? process.execPath : path.resolve(HUB_DIR)).split(/[\\/]Cellar[\\/]/)[0];
  const brew = path.join(prefix, 'bin', 'brew');
  const version = () => execFileSync(path.join(prefix, 'bin', NAME), ['--version'], { encoding: 'utf8' }).trim();
  const before = version();
  try {
    execFileSync(brew, ['update', '--quiet'], { stdio: 'inherit' });
  } catch {
    fail('brew update failed; see its output above');
  }
  try {
    brewUpgrade(brew, NAME);
  } catch (err) {
    fail(err.message);
  }
  if (version() === before) return console.log('already up to date');
  refreshAgentFiles(path.join(prefix, 'bin', NAME));
  await restartHub(path.join(prefix, 'bin', NAME));
}

// The single executable: replace it with the latest release's, then restart the hub with it.
async function binaryUpdate() {
  console.log('checking for a newer release...');
  let version;
  try {
    version = await replaceExecutable(HUB_DIR, process.execPath);
  } catch (err) {
    fail(`update failed: ${err.message}`);
  }
  if (!version) return console.log('already up to date');
  console.log(`installed ${NAME} ${version} at ${process.execPath}`);
  refreshAgentFiles(process.execPath);
  await restartHub(process.execPath);
}

// A folder install.sh installed before 0.4.0: run this version's install.sh, which installs the
// executable into the same bin folder and removes the folder, then restart the hub with it.
async function scriptUpdate() {
  const home = path.dirname(path.resolve(HUB_DIR));
  const { bin = path.join(os.homedir(), '.local', 'bin') } = readJsonFile(path.join(HUB_DIR, '.install.json'), {});
  const exe = path.join(bin, NAME);
  const before = readJsonFile(path.join(HUB_DIR, 'package.json'), {}).version;
  execFileSync('sh', [path.join(HUB_DIR, 'install.sh')], {
    stdio: 'inherit',
    env: { ...process.env, CRDESK_HOME: home, CRDESK_BIN: bin },
  });
  if (execFileSync(exe, ['--version'], { encoding: 'utf8' }).trim() === before) return;
  refreshAgentFiles(exe);
  await restartHub(exe);
}

// Same port, repos and tailnet sharing as before. `command` runs the restart instead of this copy
// of the code (Homebrew has just replaced it).
async function restartHub(command = null) {
  const hub = await running(values.port === undefined ? undefined : Number(values.port));
  if (!hub) return console.log(`updated; ${NAME} isn't running ("${NAME} up" starts it)`);
  if (!hub.pid) return console.log(`updated; restart the hub on port ${hub.port} yourself to use it`);
  await stopHub(hub);
  if (command) {
    // run from the state folder, outside any repo, so up adds none
    execFileSync(command, ['up', '--port', String(hub.port), ...(hub.tailnet ? ['--tailnet'] : [])], { cwd: STATE_DIR, stdio: 'inherit' });
  } else {
    values.port = String(hub.port);
    values.tailnet = Boolean(hub.tailnet);
    await up({ addRepo: false });
  }
  console.log('updated and restarted. Agents running "wait" lost their connection: run it again.');
}

/** `telemetry [on | off]`: whether the daily ping that counts active installs is sent, or turn it on or off. */
function telemetry() {
  const change = positionals[1];
  if (change !== undefined && change !== 'on' && change !== 'off') fail(`use "${NAME} telemetry", "${NAME} telemetry on" or "${NAME} telemetry off"`);
  if (change) setOff(change === 'off');
  const off = offBecause();
  console.log(off ? `the daily ping is off: ${off}` : `the daily ping is on: once a day, a random id (in ${TELEMETRY_FILE}), the version, OS and CPU type`);
}

async function status() {
  const hub = await running(values.port === undefined ? undefined : Number(values.port));
  if (!hub) {
    console.log(`${NAME} is not running`);
    process.exit(3);
  }
  printLinks(hub);
}

/**
 * Holds one connection to the CR's decision stream (no polling) and exits as soon as a decision
 * arrives, printing e.g. "CR-017 approved (revision 2)". If the CR already has a decision on its
 * latest revision, it exits at once. Agents waiting on different CRs each run their own and only
 * hear about their CR.
 */
async function wait() {
  const EXIT = { approved: 10, changes: 11, cancelled: 12, chat: 13 };
  if (!/^\d{3,}$/.test(values.cr ?? '')) fail('--cr NNN is required: the CR to wait for, like 017');
  const repo = await requireRepo();
  const port = values.port ?? readJsonFile(STATE, null)?.port ?? DEFAULT_PORT;
  const hub = `http://127.0.0.1:${port}`;
  const get = async (url) => {
    try {
      return await fetch(url);
    } catch (err) {
      fail(`can't reach the hub at ${hub}: ${err.cause?.code ?? err.message}`);
    }
  };

  const site = (await (await get(`${hub}/api/repos`)).json().catch(() => [])).find((r) => r.path === repo);
  if (!site) fail(`the hub at ${hub} doesn't serve ${repo}: run "up" in it first`);
  const res = await get(`${hub}${site.url}api/crs/${values.cr}/decisions`);
  if (!res.ok) fail(`hub said ${res.status} for CR ${values.cr}: ${(await res.text().catch(() => '')).trim() || 'error'}`);

  try {
    for await (const { cr, state, revision, sent, thread } of decisions(res.body)) {
      const what = state === 'approved' || state === 'cancelled' ? state
        : state === 'chat' ? 'the owner wrote in the chat'
        : thread ? `changes requested, with a comment sent at ${thread}`
        : sent ? 'changes requested, with new comments sent' : 'changes requested';
      console.log(`CR-${cr} ${what} (revision ${revision})`);
      process.exit(EXIT[state]);
    }
  } catch (err) {
    fail(`lost the connection to the hub: ${err.message}`);
  }
  fail('the hub closed the connection');
}

/** `watch`: one line per decision on the repo's CRs (lib/decisions.js); outside a git repo it exits at once. */
async function watchCommand() {
  const repo = await findRepo();
  if (repo) await watch(repo, () => values.port ?? readJsonFile(STATE, null)?.port ?? DEFAULT_PORT, values.agent);
}

function guide() {
  process.stdout.write(fs.readFileSync(path.join(HUB_DIR, 'docs', 'agent-guide.md'), 'utf8'));
}

// Where agent files are, and what this version writes into them.
function agentFiles() {
  return {
    home: os.homedir(),
    repos: readJsonFile(REPOS, []),
    command: agentCommand(stableHubDir(HUB_DIR)),
    version: readJsonFile(path.join(HUB_DIR, 'package.json'), {}).version,
    guide: fs.readFileSync(path.join(HUB_DIR, 'docs', 'agent-guide.md'), 'utf8'),
  };
}

// The guide file Aider reads: the hub folder's, or in the single executable a copy the hub refreshes
function aiderGuide() {
  if (!SEA) return path.join(stableHubDir(HUB_DIR), 'docs', 'agent-guide.md');
  fs.mkdirSync(path.dirname(GUIDE_COPY), { recursive: true });
  fs.writeFileSync(GUIDE_COPY, fs.readFileSync(path.join(HUB_DIR, 'docs', 'agent-guide.md')));
  return GUIDE_COPY;
}

// After an update, the new version rewrites the agent files (this process still runs the old code).
function refreshAgentFiles(command = null) {
  const [file, args] = command ? [command, []] : self();
  execFileSync(file, [...args, 'install', '--refresh'], { stdio: 'inherit' });
}

const PLUGIN_DIR = path.join(STATE_DIR, 'claude-code');

/**
 * `install claude-code` for every project: writes the plugin and has Claude Code install or update
 * it (lib/claude-plugin.js), then removes the skill earlier versions wrote in ~/.claude/skills.
 * With `quiet` (`install --refresh`), it does nothing when the plugin is current, and a refusal from
 * Claude Code is a note instead of an error. `switching` (a refresh that replaces the old skill)
 * still says to restart Claude Code.
 */
function installClaudePlugin({ quiet = false, switching = false } = {}) {
  const at = agentFiles();
  const skill = render('claude-code', { ...at, project: false, plugin: true });
  const changed = writePlugin(PLUGIN_DIR, { command: at.command, version: at.version, skill });
  if (quiet && !changed) return;

  let done;
  try {
    done = registerPlugin(PLUGIN_DIR);
  } catch (err) {
    if (!(err instanceof PluginError)) throw err;
    if (quiet) return console.log(`note: ${err.message}`);
    fail(err.message);
  }
  if (!done) return console.log(notOnPath(PLUGIN_DIR));
  console.log(`${done} the Claude Code plugin ${PLUGIN_ID} (from ${PLUGIN_DIR})`);

  const removed = removeOldSkill(path.join(os.homedir(), AGENTS['claude-code'].global), values.force);
  if (removed) console.log(removed);
  // /reload-plugins re-reads the skill but leaves a running session's monitor as it was.
  if (!quiet || switching) console.log('Next: restart Claude Code (quit, then `claude --resume` to carry on a session) so it starts the plugin\'s monitor, then ask it to put work up for review.');
}

async function installAgent() {
  if (values.refresh) {
    const found = refresh(agentFiles());
    for (const f of found) {
      if (f.edited) console.log(`left ${f.file} alone: it was edited since ${NAME} wrote it`);
      else if (!f.current) console.log(`updated ${f.file}`);
    }
    // The Claude Code skill earlier versions wrote in ~/.claude/skills is replaced by the plugin, as
    // `install claude-code` would now do; an edited one stays.
    const oldSkill = found.some((f) => f.agent === 'claude-code' && !f.project && !f.edited);
    if (fs.existsSync(PLUGIN_DIR)) installClaudePlugin({ quiet: true });
    else if (oldSkill) installClaudePlugin({ quiet: true, switching: true });
    return;
  }
  const agent = positionals[1];
  const width = Math.max(...Object.keys(AGENTS).map((a) => a.length));
  const list = Object.entries(AGENTS).map(([id, a]) => `  ${id.padEnd(width)}  ${a.label}${a.global ? '' : ' (always for the repo you\'re in)'}`).join('\n');
  if (!agent) {
    console.log(`Usage: ${NAME} install AGENT [--project] [--force]\n       ${NAME} install --refresh\n\nAgents:\n${list}`);
    return;
  }
  const spec = AGENTS[agent] ?? fail(`unknown agent: ${agent}\n\nAgents:\n${list}`);
  if (agent === 'claude-code' && !values.project) return installClaudePlugin();
  const project = values.project || !spec.global;
  const base = project ? await requireRepo() : os.homedir();
  const { command, version, guide } = agentFiles();
  const guideFile = agent === 'aider' ? aiderGuide() : null;
  const { file, status, note } = install(agent, { base, project, command, version, guide, guideFile, force: values.force });
  if (status === 'skipped') fail(`skipped ${file}: ${note}`);
  console.log(`${status === 'present' ? 'already installed:' : status} ${file}`);
  if (!values.project && !spec.global) console.log(`${spec.label} reads it only from a project, so it went into ${base}.`);
  console.log(`Next: ${spec.use}.`);
}

/** The Windows user PATH, as install.ps1 sets it. */
function windowsUserPath() {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', "[Environment]::GetEnvironmentVariable('Path', 'User')"], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

/** `uninstall`: shows what it will remove, asks (unless --yes), then removes it. */
async function uninstall() {
  const at = agentFiles();
  const kind = installKind(HUB_DIR);
  const steps = uninstallPlan({
    installed: findInstalled(at),
    pluginDir: PLUGIN_DIR,
    install: kind,
    exe: process.execPath,
    hubDir: HUB_DIR,
    stateDir: STATE_DIR,
    repos: at.repos,
    purge: values.purge,
    aiderConfig: path.join(os.homedir(), '.aider.conf.yml'),
    aiderGuide: SEA ? GUIDE_COPY : path.join(stableHubDir(HUB_DIR), 'docs', 'agent-guide.md'),
    userPath: process.platform === 'win32' ? windowsUserPath() : null,
  });
  const hub = await running(values.port === undefined ? undefined : Number(values.port));
  console.log(`${NAME} uninstall will:\n${hub ? `  stop the hub on port ${hub.port}\n` : ''}${describePlan(steps)}`);
  if (!values.yes) {
    if (!process.stdin.isTTY) fail('add --yes to uninstall without being asked');
    const { createInterface } = await import('node:readline/promises');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question('Go ahead? [y/N] ');
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) return console.log('nothing removed');
  }

  if (hub?.pid) await stopHub(hub);
  else if (hub) console.log(`note: the hub on port ${hub.port} wasn't started by "up"; stop it yourself`);
  for (const step of steps) {
    if (step.kind === 'plugin') {
      for (const args of [['plugin', 'uninstall', PLUGIN_ID], ['plugin', 'marketplace', 'remove', NAME]]) {
        const r = spawnSync('claude', args, { stdio: 'ignore', shell: process.platform === 'win32' });
        if (r.status !== 0) console.log(`note: "claude ${args.join(' ')}" didn't work; run it yourself`);
      }
      console.log('removed the Claude Code plugin');
    } else if (step.kind === 'file') {
      removeAgentFile(step.path);
      console.log(`deleted ${step.path}`);
    } else if (step.kind === 'data') {
      purgeRepo(path.dirname(step.path));
      console.log(`deleted ${step.path}`);
    } else if (step.kind === 'aider') {
      fs.writeFileSync(step.path, step.text);
      console.log(`took the guide out of ${step.path}`);
    } else if (step.kind === 'path') {
      const kept = windowsUserPath().split(';').filter((p) => p && p.toLowerCase() !== step.path.toLowerCase()).join(';');
      const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', "[Environment]::SetEnvironmentVariable('Path', $env:KEPT, 'User')"], { env: { ...process.env, KEPT: kept }, stdio: 'ignore' });
      console.log(r.status === 0 ? `took ${step.path} off your PATH` : `note: take ${step.path} off your PATH yourself`);
    }
  }
  const exe = steps.find((s) => s.kind === 'exe');
  if (exe?.install === 'homebrew') {
    if (spawnSync('brew', ['uninstall', NAME], { stdio: 'inherit' }).status !== 0) console.log(`note: run "brew uninstall ${NAME}" yourself`);
  } else if (exe?.install === 'script') {
    fs.rmSync(exe.path, { recursive: true, force: true });
    console.log(`deleted ${exe.path}`);
  } else if (exe?.install === 'binary') {
    if (process.platform === 'win32') {
      // a running .exe can't be deleted: a detached shell deletes it once this process has exited
      spawn('cmd.exe', ['/d', '/c', `ping -n 3 127.0.0.1 >nul & del /f /q "${exe.path}"`], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else {
      fs.rmSync(exe.path, { force: true });
    }
    console.log(`removed ${exe.path}`);
  }
  if (steps.some((s) => s.kind === 'state')) {
    fs.rmSync(STATE_DIR, { recursive: true, force: true });
    console.log(`deleted ${STATE_DIR}`);
  }
  for (const s of steps.filter((s) => s.kind === 'kept' || s.kind === 'note')) {
    console.log(`${s.kind === 'kept' ? 'kept' : 'left'} ${s.path} (${s.note})`);
  }
  console.log(`${NAME} is uninstalled.`);
}

if (serving) {
  // the hub keeps the process running
} else if (values.version) {
  console.log(JSON.parse(fs.readFileSync(path.join(HUB_DIR, 'package.json'), 'utf8')).version);
} else if (values.help || positionals[0] === 'help') {
  process.stdout.write(USAGE);
} else {
  const commands = { start, stop, up, down, status, wait, watch: watchCommand, update, uninstall, guide, install: installAgent, telemetry };
  const command = commands[positionals[0]];
  if (!command || positionals.length > (command === installAgent || command === telemetry ? 2 : 1)) {
    fail(`${positionals[0] ? `unknown command: ${positionals.join(' ')}` : 'no command given'}\n\n${USAGE}`);
  }
  await command();
}

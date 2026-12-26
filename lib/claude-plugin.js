import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readStamp } from './install.js';
import { NAME } from './name.js';

/*
 * The Claude Code plugin, written by `install claude-code` into a folder of the state folder that
 * Claude Code reads as a local marketplace:
 *
 *   <dir>/.claude-plugin/marketplace.json   the marketplace, named NAME, with one plugin
 *   <dir>/plugin/.claude-plugin/plugin.json  the plugin, versioned like crdesk
 *   <dir>/plugin/monitors/monitors.json      runs `crdesk watch --agent <session id>` in the
 *                                            background of every session: each line it prints
 *                                            (the owner approved one of the session's CRs,
 *                                            requested changes, sent more comments or cancelled
 *                                            it) reaches
 *                                            Claude as a notification, idle or not
 *   <dir>/plugin/skills/NAME/SKILL.md        the skill, as for the other agents
 *
 * registerPlugin then runs the claude command to add the folder as a marketplace and install the
 * plugin from it (or update both).
 */

/** The files of the plugin, as { relative path: contents }. */
export function pluginFiles({ command, version, skill }) {
  const json = (data) => `${JSON.stringify(data, null, 2)}\n`;
  return {
    '.claude-plugin/marketplace.json': json({
      name: NAME,
      owner: { name: NAME },
      plugins: [{ name: NAME, source: './plugin', description: `Local code review with ${NAME}` }],
    }),
    'plugin/.claude-plugin/plugin.json': json({
      name: NAME,
      version,
      author: { name: 'LocalhostHermit', url: 'https://github.com/localhosthermit' },
      homepage: 'https://crdesk.dev',
      license: 'MIT',
      description: `Local code review with ${NAME}: the skill, and a monitor that tells Claude when the owner approves a CR, requests changes, sends more comments or cancels it.`,
    }),
    'plugin/monitors/monitors.json': json([
      {
        name: 'decisions',
        command: `${command} watch --agent "$CLAUDE_CODE_SESSION_ID"`,
        description: `The owner's decisions on this repo's CRs (${NAME} watch)`,
      },
    ]),
    [`plugin/skills/${NAME}/SKILL.md`]: skill,
  };
}

/** Writes the plugin under `dir`; returns true if any file changed. */
export function writePlugin(dir, at) {
  let changed = false;
  for (const [rel, text] of Object.entries(pluginFiles(at))) {
    const file = path.join(dir, rel);
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    changed = true;
  }
  return changed;
}

/** The plugin's id in Claude Code: plugin NAME from the marketplace NAME. */
export const PLUGIN_ID = `${NAME}@${NAME}`;

/** Claude Code turned down a step of the install; the message says how to finish by hand. */
export class PluginError extends Error {}

/** Runs the claude command: { ok, out } with what it printed. */
function claude(...args) {
  try {
    return { ok: true, out: execFileSync('claude', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (err) {
    return { ok: false, out: `${err.stdout ?? ''}${err.stderr ?? ''}`.trim() || err.message };
  }
}

/** The commands that install the plugin in `dir` by hand. */
function byHand(dir) {
  return `claude plugin marketplace add ${JSON.stringify(dir)} && claude plugin install ${PLUGIN_ID}`;
}

/**
 * Has Claude Code install the plugin written in `dir`, or update it if it's installed. Returns
 * 'installed' or 'updated', or null when the claude command isn't on PATH. Throws PluginError when
 * Claude Code refuses a step.
 */
export function registerPlugin(dir) {
  if (!claude('--version').ok) return null;

  // 1. the folder as a marketplace: added the first time, refreshed after
  const known = claude('plugin', 'marketplace', 'list', '--json');
  if (known.ok && known.out.includes(dir)) {
    claude('plugin', 'marketplace', 'update', NAME);
  } else {
    const added = claude('plugin', 'marketplace', 'add', dir);
    if (!added.ok) throw new PluginError(`claude couldn't add the marketplace in ${dir}: ${added.out}\nTry: ${byHand(dir)}`);
  }

  // 2. the plugin from it: installed the first time, updated after
  const listed = claude('plugin', 'list', '--json');
  const action = listed.ok && listed.out.includes(PLUGIN_ID) ? 'update' : 'install';
  const done = claude('plugin', action, PLUGIN_ID);
  if (!done.ok) throw new PluginError(`claude couldn't ${action} ${PLUGIN_ID}: ${done.out}\nTry: ${byHand(dir)}`);
  return action === 'update' ? 'updated' : 'installed';
}

/** What to tell the owner when the claude command isn't on PATH. */
export function notOnPath(dir) {
  return `wrote the plugin in ${dir}, but the claude command isn't on PATH; install it with:\n  ${byHand(dir)}`;
}

/**
 * Removes the skill earlier versions wrote at `file` (~/.claude/skills/NAME/SKILL.md), now that the
 * plugin carries it, unless it was edited or isn't ours (`force` removes it anyway). Returns what
 * happened, or null if there was none.
 */
export function removeOldSkill(file, force) {
  if (!fs.existsSync(file)) return null;
  const stamp = readStamp(fs.readFileSync(file, 'utf8'));
  if (!stamp || (stamp.edited && !force)) {
    return `note: ${file} is still there (${stamp ? 'edited' : `not from ${NAME}`}); --force removes it`;
  }
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  return `removed ${path.dirname(file)}: the plugin has the skill now`;
}

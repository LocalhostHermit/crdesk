import fs from 'node:fs';
import path from 'node:path';
import { NAME } from './name.js';

/*
 * `install <agent>`: writes the files that teach a coding agent to use the hub. Each file points
 * the agent at docs/agent-guide.md in this hub's folder, through a path that stays valid when the
 * hub is updated (see stableHubDir).
 *
 * AGENTS lists, per agent, the file to write: `project` is its path inside a repo, `global` its
 * path inside the home folder (null when the agent only reads it from a project). `kind` is its
 * format, written by render().
 */
export const AGENTS = {
  'claude-code': { label: 'Claude Code', kind: 'skill', project: `.claude/skills/${NAME}/SKILL.md`, global: `.claude/skills/${NAME}/SKILL.md`, use: `run /${NAME} in Claude Code` },
  codex: { label: 'Codex', kind: 'skill', project: `.agents/skills/${NAME}/SKILL.md`, global: `.agents/skills/${NAME}/SKILL.md`, use: `use $${NAME} in Codex` },
  cursor: { label: 'Cursor', kind: 'skill', project: `.cursor/skills/${NAME}/SKILL.md`, global: null, use: `run /${NAME} in Cursor` },
  copilot: { label: 'GitHub Copilot', kind: 'skill', project: `.github/skills/${NAME}/SKILL.md`, global: `.agents/skills/${NAME}/SKILL.md`, use: `run /${NAME} in Copilot` },
  opencode: { label: 'OpenCode', kind: 'opencode', project: `.opencode/commands/${NAME}.md`, global: `.config/opencode/commands/${NAME}.md`, use: `run /${NAME} in OpenCode` },
  gemini: { label: 'Gemini CLI', kind: 'gemini', project: `.gemini/commands/${NAME}.toml`, global: `.gemini/commands/${NAME}.toml`, use: `run /${NAME} in Gemini CLI` },
  windsurf: { label: 'Windsurf', kind: 'workflow', project: `.windsurf/workflows/${NAME}.md`, global: `.codeium/windsurf/global_workflows/${NAME}.md`, use: `run /${NAME} in Windsurf` },
  cline: { label: 'Cline', kind: 'workflow', project: `.clinerules/workflows/${NAME}.md`, global: `.cline/data/workflows/${NAME}.md`, use: `run /${NAME}.md in Cline` },
  aider: { label: 'Aider', kind: 'aider', project: '.aider.conf.yml', global: '.aider.conf.yml', use: 'Aider reads the guide at the start of every chat' },
};

const DESCRIPTION = 'Local code review without GitHub PRs: start the hub for a repo, create a change request (CR) from commits, read the owner\'s comments, reply, add revisions, and wait for the owner\'s approval or requested changes. Use when the user asks to put changes up for review, to start a review, to check or answer review comments, or invokes /' + NAME + '.';

/**
 * The hub's folder as a path that survives updates: Homebrew's opt link instead of the versioned
 * Cellar folder, and install.sh's "current" link instead of the version folder it points to.
 */
export function stableHubDir(hubDir) {
  const real = fs.realpathSync(hubDir);
  const brew = real.match(new RegExp(`^(.*)[\\\\/]Cellar[\\\\/]${NAME}[\\\\/][^\\\\/]+[\\\\/](.*)$`));
  if (brew) {
    const opt = path.join(brew[1], 'opt', NAME, brew[2]);
    if (fs.existsSync(opt) && fs.realpathSync(opt) === real) return opt;
  }
  const current = path.join(path.dirname(real), 'current');
  if (fs.existsSync(current) && fs.realpathSync(current) === real) return current;
  return real;
}

/** The instructions every agent gets, in Markdown. */
function body(hub, agent) {
  const main = `node "${path.join(hub, 'bin', 'main.js')}"`;
  const background = agent === 'claude-code' ? ' with `run_in_background: true`' : ' in the background if you can';
  return `Read \`${path.join(hub, 'docs', 'agent-guide.md')}\` and follow it. In that guide, \`HUB\` is \`${hub}\`.

After you hand over a CR or a revision, run \`${main} wait --cr <id>\` from the repo under review${background}. It exits 10 when the owner approves and 11 when they request changes. Then read their comments and carry on as the guide says.
`;
}

/** The file's contents for an agent whose kind writes a whole file. */
export function render(agent, hub) {
  const { kind } = AGENTS[agent];
  const text = body(hub, agent);
  if (kind === 'skill') return `---\nname: ${NAME}\ndescription: ${JSON.stringify(DESCRIPTION)}\n---\n\n# ${NAME}\n\n${text}`;
  if (kind === 'opencode') return `---\ndescription: Put your work up for review with ${NAME}\n---\n\n${text}`;
  if (kind === 'gemini') return `description = "Put your work up for review with ${NAME}"\nprompt = '''\n${text}'''\n`;
  if (kind === 'workflow') return `# ${NAME}\n\nPut your work up for review with ${NAME}.\n\n${text}`;
  throw new Error(`no file contents for ${agent}`);
}

/**
 * `text` (an .aider.conf.yml) with `file` added to its `read:` list, or null when the list is
 * written in a way this doesn't edit. Handles no `read:` yet, a block list, a single value and a
 * one-line [list].
 */
export function addAiderRead(text, file) {
  const item = JSON.stringify(file);
  const lines = text.split('\n');
  const at = lines.findIndex((l) => /^read:/.test(l));
  if (at === -1) return `${text}${text && !text.endsWith('\n') ? '\n' : ''}read:\n  - ${item}\n`;
  const rest = lines[at].slice(5).trim();
  if (rest === '') {
    let end = at + 1;
    while (end < lines.length && /^\s+-\s/.test(lines[end])) end++;
    const indent = end > at + 1 ? lines[at + 1].match(/^\s+/)[0] : '  ';
    lines.splice(end, 0, `${indent}- ${item}`);
    return lines.join('\n');
  }
  if (rest.startsWith('[')) {
    if (!/^\[.*\]$/.test(rest)) return null;
    const inner = rest.slice(1, -1).trim();
    lines[at] = `read: [${inner ? `${inner}, ` : ''}${item}]`;
    return lines.join('\n');
  }
  if (/^[|>&*!]/.test(rest)) return null;
  lines.splice(at, 1, 'read:', `  - ${rest}`, `  - ${item}`);
  return lines.join('\n');
}

/**
 * Installs `agent` under `base` (the home folder, or a repo with project = true). Returns
 * { file, status, note }: status is 'installed', 'present' (already there) or 'skipped' (note
 * says why). With force, a different file in the way (or a link to a skill folder) is replaced.
 */
export function install(agent, { base, project, hub, force = false }) {
  const spec = AGENTS[agent];
  const rel = project || !spec.global ? spec.project : spec.global;
  const file = path.join(base, rel);
  const guide = path.join(hub, 'docs', 'agent-guide.md');
  const read = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
  const write = (text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return { file, status: 'installed' };
  };

  if (spec.kind === 'aider') {
    const text = read() ?? '';
    if (text.includes(guide)) return { file, status: 'present' };
    const next = addAiderRead(text, guide);
    if (next === null) return { file, status: 'skipped', note: `add ${guide} to its read: list yourself` };
    return write(next);
  }
  const contents = render(agent, hub);
  // A skill folder that is a link (the way the skill used to be set up) is never written through.
  const dir = path.dirname(file);
  if (spec.kind === 'skill' && fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) {
    if (!force) return { file, status: 'skipped', note: `${dir} is a link to ${fs.readlinkSync(dir)}; --force replaces it` };
    fs.unlinkSync(dir);
  }
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) {
    if (!force) return { file, status: 'skipped', note: `it's a link; --force replaces it` };
    fs.unlinkSync(file);
  }
  const old = read();
  if (old === contents) return { file, status: 'present' };
  if (old !== null && !force) return { file, status: 'skipped', note: 'a different file is there; --force replaces it' };
  return write(contents);
}

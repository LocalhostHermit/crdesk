import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NAME } from './name.js';

/*
 * `install <agent>`: writes the files that teach a coding agent to use the hub. Each file holds the
 * whole agent guide, the command to run crdesk through a path that stays valid when the hub is
 * updated (see stableHubDir, and agentCommand in self.js), and a stamp: the crdesk version that
 * wrote it and a hash of the rest, which shows whether someone edited it. The file tells the agent to reinstall it when crdesk's
 * version differs; `update` and `install --refresh` rewrite unedited files that are out of date.
 * Aider reads the guide from a file instead.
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

const STAMP = new RegExp(`^(?:<!-- |# )${NAME} (\\S+) sha256:([0-9a-f]{16})(?: -->)?\\n`, 'm');
const digest = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);

/** The command that rewrites this agent's file, as the agent runs it. */
function reinstall(agent, main, project) {
  return `${main} install ${agent}${project && AGENTS[agent].global ? ' --project' : ''}`;
}

/** The instructions every agent gets, in Markdown: what to check first, then the whole guide. */
function body(agent, { command: main, version, guide, project, plugin = false }) {
  const background = agent === 'claude-code' ? ' with `run_in_background: true`' : ' in the background if you can';
  const waiting = plugin
    ? `The ${NAME} plugin runs \`${main} watch\` in the background of this session. When the owner approves one of this session's CRs, requests changes, sends more comments or cancels it, you get a notification that starts with \`${NAME}:\`, even while you're idle, so you don't need \`${main} wait\`. When it says changes were requested or more comments were sent, read the comments and carry on as the guide says. When it says a CR was cancelled, move the CRs stacked on it onto its base, as the guide's step 7 says.

Add \`-H "x-crdesk-agent: $CLAUDE_CODE_SESSION_ID"\` to every request you send to the hub (creating a CR, adding a revision, replying, \`ready\`). It makes this session the CR's agent, so the notifications for that CR come here and not to other sessions in the same repo.`
    : `After you hand over a CR or a revision, run \`${main} wait --cr <id>\` from the repo under review${background}. It exits 10 when the owner approves, 11 when they request changes and 12 when the CR is cancelled. Then carry on as the guide says.`;
  return `This file is ${NAME}'s guide for coding agents, version ${version}. Before anything else, run \`${main} --version\`. If it prints a version other than ${version}, run \`${reinstall(agent, main, project)}\`, then read this file again and follow that version instead.

Where the guide says \`${NAME}\`, run \`${main}\`. ${waiting}

${guide}`;
}

/**
 * The file's contents for an agent whose kind writes a whole file. `at` is { command (how the agent
 * runs crdesk), version, guide (the guide's text), project, plugin (the skill of the Claude Code
 * plugin, whose monitor replaces `wait`) }.
 */
export function render(agent, at) {
  const { kind } = AGENTS[agent];
  const text = body(agent, at);
  let file;
  if (kind === 'skill') file = `---\nname: ${NAME}\ndescription: ${JSON.stringify(DESCRIPTION)}\n---\n\n# ${NAME}\n\n${text}`;
  else if (kind === 'opencode') file = `---\ndescription: Put your work up for review with ${NAME}\n---\n\n${text}`;
  else if (kind === 'gemini') file = `description = "Put your work up for review with ${NAME}"\nprompt = '''\n${text}'''\n`;
  else if (kind === 'workflow') file = `# ${NAME}\n\nPut your work up for review with ${NAME}.\n\n${text}`;
  else throw new Error(`no file contents for ${agent}`);
  // The stamp goes after the front matter, which agents expect at the very top.
  const line = `${kind === 'gemini' ? '# ' : '<!-- '}${NAME} ${at.version} sha256:${digest(file)}${kind === 'gemini' ? '' : ' -->'}\n`;
  const front = file.match(/^---\n[\s\S]*?\n---\n/)?.[0] ?? '';
  return front + line + file.slice(front.length);
}

/** A file's stamp: { version, edited }, or null if crdesk didn't write it. */
export function readStamp(text) {
  const m = text.match(STAMP);
  if (!m) return null;
  return { version: m[1], edited: digest(text.replace(m[0], '')) !== m[2] };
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
 * Installs `agent` under `base` (the home folder, or a repo with project = true); `command`,
 * `version` and `guide` are as in render(), and `guideFile` is the file Aider reads. Returns
 * { file, status, note }: status is 'installed', 'updated' (an unedited file from crdesk was out of
 * date), 'present' (already there) or 'skipped' (note says why). With force, a different or edited file in the way (or a link to a skill folder) is replaced.
 */
export function install(agent, { base, project, command, version, guide, guideFile, force = false }) {
  const spec = AGENTS[agent];
  const rel = project || !spec.global ? spec.project : spec.global;
  const file = path.join(base, rel);
  const read = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
  const write = (text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return { file, status: 'installed' };
  };

  if (spec.kind === 'aider') {
    const text = read() ?? '';
    if (text.includes(JSON.stringify(guideFile))) return { file, status: 'present' };
    const next = addAiderRead(text, guideFile);
    if (next === null) return { file, status: 'skipped', note: `add ${guideFile} to its read: list yourself` };
    return write(next);
  }
  const contents = render(agent, { command, version, guide, project: project || !spec.global });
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
  const stamp = old === null ? null : readStamp(old);
  if (stamp && !stamp.edited) return { ...write(contents), status: 'updated' };
  if (old !== null && !force) {
    return { file, status: 'skipped', note: `${stamp ? 'it was edited since crdesk wrote it' : 'a different file is there'}; --force replaces it` };
  }
  return write(contents);
}

/**
 * The agent files crdesk wrote in the home folder `home` and in each repo of `repos`, compared with
 * what this version writes: [{ agent, file, project, version, edited, current }].
 */
export function findInstalled({ home, repos = [], command, version, guide }) {
  const found = [];
  const look = (agent, base, rel, project) => {
    const file = path.join(base, rel);
    if (found.some((f) => f.file === file)) return; // Codex and Copilot share a global file
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      return;
    }
    const stamp = readStamp(text);
    if (!stamp) return;
    const current = text === render(agent, { command, version, guide, project: project || !AGENTS[agent].global });
    found.push({ agent, file, project, version: stamp.version, edited: stamp.edited, current });
  };
  for (const [agent, spec] of Object.entries(AGENTS)) {
    if (spec.kind === 'aider') continue;
    if (spec.global) look(agent, home, spec.global, false);
    for (const repo of repos) look(agent, repo, spec.project, true);
  }
  return found;
}

/** Rewrites the unedited, out-of-date files findInstalled() finds; returns what it found. */
export function refresh(where) {
  const found = findInstalled(where);
  for (const f of found) {
    if (f.current || f.edited) continue;
    fs.writeFileSync(f.file, render(f.agent, { ...where, project: f.project || !AGENTS[f.agent].global }));
  }
  return found;
}

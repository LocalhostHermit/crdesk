import claudeCode from './assets/agents/claude-code.svg';
import codex from './assets/agents/codex.svg';
import cursor from './assets/agents/cursor.svg';
import copilot from './assets/agents/copilot.svg';
import opencode from './assets/agents/opencode.svg';
import gemini from './assets/agents/gemini.svg';
import windsurf from './assets/agents/windsurf.svg';
import cline from './assets/agents/cline.svg';
import other from './assets/agents/other.svg';

// The agents `crdesk install` knows. Their logos are files in assets/agents/; Aider has none.
export type Agent = { id: string; name: string; logo?: string; color?: string; letter?: string };

export const AGENTS: Agent[] = [
  { name: "Claude Code", id: "claude-code", logo: claudeCode, color: "#D97757" },
  { name: "Codex", id: "codex", logo: codex },
  { name: "Cursor", id: "cursor", logo: cursor },
  { name: "GitHub Copilot", id: "copilot", logo: copilot },
  { name: "OpenCode", id: "opencode", logo: opencode },
  { name: "Gemini CLI", id: "gemini", logo: gemini, color: "#8E75B2" },
  { name: "Windsurf", id: "windsurf", logo: windsurf },
  { name: "Cline", id: "cline", logo: cline },
  { name: "Aider", id: "aider", letter: "A" },
];

// The icon for the "any other agent" row.
export const OTHER_LOGO = other;

// For agents crdesk install doesn't know: the agent saves the guide as a skill of its own, with
// a version line that tells it to refresh the skill when crdesk is updated.
export const GUIDE_PROMPT =
  "Install crdesk as a skill for yourself, the way `crdesk install` does for other agents. Run `crdesk --version` and `crdesk guide`. In the folder where you load skills or rules for every project, save the guide's full output, unchanged, as a skill named crdesk that you use when I ask to put work up for review, open a CR, or mention crdesk. Put this line at its top, with the version filled in: \"crdesk guide, version X. Before anything else, run `crdesk --version`. If it prints another version, run `crdesk guide`, replace the guide in this file with its output, update this line, and follow the new guide.\" Then tell me where you saved it.";

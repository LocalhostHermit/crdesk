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

export const GUIDE_PROMPT = 'Read https://github.com/shree-venkatesh/crdesk/blob/main/docs/agent-guide.md and follow it to put your work up for review.';

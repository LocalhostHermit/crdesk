/*
 * How this copy of crdesk runs: from a folder of files (a clone, Homebrew, install.sh), or as a
 * single executable (Node's single executable applications), whose files are only readable
 * through node:fs inside the process.
 */
import path from 'node:path';
import { isSea } from 'node:sea';
import { fileURLToPath } from 'node:url';

/** True in the single executable. */
export const SEA = isSea();

/** The folder with bin/, lib/, docs/ and diffx/dist/. In the single executable, readable only by this process. */
export const OWN_DIR = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

const MAIN = fileURLToPath(new URL('../bin/main.js', import.meta.url));

/** [file, args] that run `crdesk <args>` again as a child process. */
export function self(...args) {
  return SEA ? [process.execPath, args] : [process.execPath, [MAIN, ...args]];
}

/** The command an agent runs for crdesk, quoted for a shell. */
export function agentCommand(hubDir) {
  return SEA ? `"${process.execPath}"` : `node "${path.join(hubDir, 'bin', 'main.js')}"`;
}

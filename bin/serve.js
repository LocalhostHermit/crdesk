#!/usr/bin/env node
/*
 * Serve one repo's hub on 127.0.0.1.
 *   node bin/serve.js [--repo DIR] [--port N] [--on-event COMMAND]
 *   (defaults: current directory, 39700)
 *
 * --on-event runs COMMAND through the shell for every event the owner causes (decisions,
 * comments, replies, resolving), one at a time, with the event as JSON on stdin. The agent's
 * own events don't run it, so a command that starts an agent can't trigger itself.
 */
import { execFileSync, spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { createHub } from '../lib/hub.js';
import { listen } from '../lib/http.js';
import { NAME } from '../lib/name.js';

const { values } = parseArgs({
  options: {
    repo: { type: 'string', default: '.' },
    port: { type: 'string', default: '39700' },
    'on-event': { type: 'string' },
  },
});

function hook(command) {
  let queue = Promise.resolve();
  return (event) => {
    if (event.by !== 'user') return;
    queue = queue.then(() => new Promise((resolve) => {
      const child = spawn(command, { shell: true, stdio: ['pipe', 'inherit', 'inherit'] });
      child.on('error', (err) => { console.error(`--on-event: ${err.message}`); resolve(); });
      child.on('close', (code) => {
        if (code) console.error(`--on-event exited with ${code} for event ${event.seq}`);
        resolve();
      });
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(event) + '\n');
    }));
  };
}

const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`--port must be a number from 1 to 65535, got "${values.port}"`);
  process.exit(1);
}

let repo;
try {
  repo = execFileSync('git', ['-C', values.repo, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
} catch {
  console.error(`not a git repository: ${values.repo}`);
  process.exit(1);
}

try {
  const onEvent = values['on-event'] ? hook(values['on-event']) : undefined;
  await listen(await createHub({ repo, onEvent }), { port });
} catch (err) {
  console.error(err.code === 'EADDRINUSE' ? `port ${port} is already in use` : err.message);
  process.exit(1);
}
console.log(`${NAME} for ${repo} at http://127.0.0.1:${port}/`);

#!/usr/bin/env node
/*
 * Serve one repo's hub on 127.0.0.1.
 *   node bin/serve.js [--repo DIR] [--port N]     (defaults: current directory, DEFAULT_PORT)
 */
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { createHub } from '../lib/hub.js';
import { listen } from '../lib/http.js';
import { NAME } from '../lib/name.js';
import { DEFAULT_PORT } from '../lib/config.js';

const { values } = parseArgs({
  options: {
    repo: { type: 'string', default: '.' },
    port: { type: 'string', default: String(DEFAULT_PORT) },
  },
});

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
  await listen(await createHub({ repo }), { port });
} catch (err) {
  console.error(err.code === 'EADDRINUSE' ? `port ${port} is already in use` : err.message);
  process.exit(1);
}
console.log(`${NAME} for ${repo} at http://127.0.0.1:${port}/`);

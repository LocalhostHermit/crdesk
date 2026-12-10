#!/usr/bin/env node
/*
 * Serve the hub on 127.0.0.1 for one or more repos.
 *   node bin/serve.js [--repo DIR]... [--port N]     (defaults: no repos, DEFAULT_PORT)
 * More repos can be added while it runs: POST /api/repos { path }.
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createHub } from '../lib/hub.js';
import { listen } from '../lib/http.js';
import { migrateCommand, migrateSkill } from '../lib/migrate.js';
import { updateChecker, updateStarter } from '../lib/update.js';
import { NAME, STATE_DIR } from '../lib/name.js';
import { DEFAULT_PORT } from '../lib/config.js';

const { values } = parseArgs({
  options: {
    repo: { type: 'string', multiple: true, default: [] },
    port: { type: 'string', default: String(DEFAULT_PORT) },
  },
});

const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`--port must be a number from 1 to 65535, got "${values.port}"`);
  process.exit(1);
}

let hub;
try {
  const hubDir = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
  for (const [migrate, what] of [[migrateCommand, 'command'], [migrateSkill, 'Claude Code skill']]) {
    try {
      migrate(hubDir);
    } catch (err) {
      console.error(`couldn't relink the ${NAME} ${what}: ${err.message}`);
    }
  }
  hub = await createHub({
    repos: values.repo,
    checkUpdate: updateChecker(hubDir),
    startUpdate: updateStarter(hubDir, port, path.join(STATE_DIR, 'update.log')),
  });
  await listen(hub, { port });
} catch (err) {
  console.error(err.code === 'EADDRINUSE' ? `port ${port} is already in use` : err.message);
  process.exit(1);
}
const repos = await (await hub(new Request(`http://127.0.0.1:${port}/api/repos`))).json();
console.log(`${NAME} at http://127.0.0.1:${port}/`);
for (const r of repos) console.log(`  ${r.path} at http://127.0.0.1:${port}${r.url}`);

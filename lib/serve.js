/*
 * Serve the hub on 127.0.0.1 for one or more repos, in the foreground: `crdesk serve`, and the
 * process `crdesk up` starts in the background.
 *   serve(['--repo', DIR, ..., '--port', N])     (defaults: no repos, DEFAULT_PORT)
 * More repos can be added while it runs: POST /api/repos { path }.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createHub } from './hub.js';
import { listen } from './http.js';
import { createPreview } from './preview.js';
import { tailnetName } from './origin.js';
import { migrateCommand, migrateSkill } from './migrate.js';
import { updateChecker, updateStarter } from './update.js';
import { startPings } from './telemetry.js';
import { NAME, STATE_DIR } from './name.js';
import { DEFAULT_PORT } from './config.js';
import { OWN_DIR, SEA } from './self.js';

/** Where the single executable keeps a copy of the agent guide, for agents that read a file (Aider). */
export const GUIDE_COPY = path.join(STATE_DIR, 'agent-guide.md');

export async function serve(args) {
  const { values } = parseArgs({
    args,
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
    const hubDir = OWN_DIR;
    // npm links and skill links point at a folder, which the single executable doesn't have
    if (!SEA) {
      for (const [migrate, what] of [[migrateCommand, 'command'], [migrateSkill, 'Claude Code skill']]) {
        try {
          migrate(hubDir);
        } catch (err) {
          console.error(`couldn't relink the ${NAME} ${what}: ${err.message}`);
        }
      }
    } else if (fs.existsSync(GUIDE_COPY)) {
      fs.writeFileSync(GUIDE_COPY, fs.readFileSync(path.join(OWN_DIR, 'docs', 'agent-guide.md')));
    }
    // The preview port is the hub's + 1; without it the hub runs, with no previews.
    const tailnet = tailnetName();
    let preview = createPreview(tailnet);
    try {
      await preview.listen(port + 1);
      preview = { port: port + 1, open: preview.open, close: preview.close };
    } catch (err) {
      console.error(`no previews: port ${port + 1} ${err.code === 'EADDRINUSE' ? 'is already in use' : `failed (${err.message})`}`);
      preview = null;
    }
    hub = await createHub({
      tailnet,
      preview,
      repos: values.repo,
      checkUpdate: updateChecker(hubDir),
      startUpdate: updateStarter(hubDir, port, path.join(STATE_DIR, 'update.log')),
    });
    await listen(hub, { port });
    startPings({ version: JSON.parse(fs.readFileSync(path.join(hubDir, 'package.json'), 'utf8')).version });
  } catch (err) {
    console.error(err.code === 'EADDRINUSE' ? `port ${port} is already in use` : err.message);
    process.exit(1);
  }
  const repos = await (await hub(new Request(`http://127.0.0.1:${port}/api/repos`))).json();
  console.log(`${NAME} at http://127.0.0.1:${port}/`);
  for (const r of repos) console.log(`  ${r.path} at http://127.0.0.1:${port}${r.url}`);
}

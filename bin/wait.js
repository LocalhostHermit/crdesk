#!/usr/bin/env node
/*
 * Wait for the owner to approve or request changes on one CR, then exit with that decision.
 *   node bin/wait.js --cr NNN [--repo DIR] [--port N]   (defaults: current directory, DEFAULT_PORT)
 *
 * Holds one connection to the CR's <repo>/api/crs/NNN/decisions stream (no polling) and exits as soon
 * as a decision arrives, printing e.g. "CR-017 approved (revision 2)". If the CR already has a
 * decision on its latest revision, it exits at once. Agents waiting on different CRs each run
 * their own wait.js and only hear about their CR.
 * Exit: 10 approved, 11 changes requested, 1 error (hub not running, connection lost).
 */
import { parseArgs } from 'node:util';
import { DEFAULT_PORT } from '../lib/config.js';
import { repoRoot } from '../lib/git.js';

const EXIT = { approved: 10, changes: 11 };
const { values } = parseArgs({
  options: {
    cr: { type: 'string' },
    repo: { type: 'string', default: '.' },
    port: { type: 'string', default: String(DEFAULT_PORT) },
  },
});

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!/^\d{3,}$/.test(values.cr ?? '')) fail('--cr NNN is required: the CR to wait for, like 017');
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`--port must be a number from 1 to 65535, got "${values.port}"`);
const hub = `http://127.0.0.1:${port}`;
const root = await repoRoot(values.repo);
if (!root) fail(`not inside a git repository: ${values.repo}`);

async function get(url) {
  try {
    return await fetch(url);
  } catch (err) {
    fail(`can't reach the hub at ${hub}: ${err.cause?.code ?? err.message}`);
  }
}

const served = await (await get(`${hub}/api/repos`)).json().catch(() => []);
const site = served.find((r) => r.path === root);
if (!site) fail(`the hub at ${hub} doesn't serve ${root}: add it with POST /api/repos`);
const url = `${hub}${site.url}api/crs/${values.cr}/decisions`;

const res = await get(url);
if (!res.ok) fail(`hub said ${res.status} for CR ${values.cr}: ${(await res.text().catch(() => '')).trim() || 'error'}`);

let buffer = '';
const decoder = new TextDecoder();
try {
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const message = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = message.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n');
      if (!data) continue;
      const { cr, state, revision } = JSON.parse(data);
      console.log(`CR-${cr} ${state === 'approved' ? 'approved' : 'changes requested'} (revision ${revision})`);
      process.exit(EXIT[state]);
    }
  }
} catch (err) {
  fail(`lost the connection to the hub: ${err.message}`);
}
fail('the hub closed the connection');

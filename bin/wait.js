#!/usr/bin/env node
/*
 * Wait for the owner to approve or request changes, then exit with that decision.
 *   node bin/wait.js [--cr NNN] [--hub URL]
 *
 * --cr NNN   only this CR; if it already has a decision on its latest revision, exit at once
 * --hub URL  default http://127.0.0.1:39700
 *
 * Holds one connection to the hub's /api/decisions stream (no polling) and exits as soon as a
 * decision arrives, printing e.g. "CR-017 approved (revision 2)".
 * Exit: 10 approved, 11 changes requested, 1 error (hub not running, connection lost).
 */
import { parseArgs } from 'node:util';

const EXIT = { approved: 10, changes: 11 };
const { values } = parseArgs({
  options: {
    cr: { type: 'string' },
    hub: { type: 'string', default: 'http://127.0.0.1:39700' },
  },
});

function fail(message) {
  console.error(message);
  process.exit(1);
}

const url = new URL('/api/decisions', values.hub);
if (values.cr !== undefined) url.searchParams.set('cr', values.cr);

let res;
try {
  res = await fetch(url);
} catch (err) {
  fail(`can't reach the hub at ${values.hub}: ${err.cause?.code ?? err.message}`);
}
if (!res.ok) fail(`hub said ${res.status}: ${(await res.json().catch(() => ({}))).error ?? 'error'}`);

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

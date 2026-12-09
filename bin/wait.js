#!/usr/bin/env node
/*
 * Wait until the owner does something on the hub, print it, exit.
 *   node bin/wait.js [--after N] [--cr NNN] [--all] [--json] [--timeout S] [--hub URL]
 *
 * --after N    cursor printed by the previous run; without it, only events from now on
 * --cr NNN     only this CR
 * --all        the agent's own events too (default: only the owner's)
 * --json       print { cursor, events } instead of text
 * --timeout S  give up after S seconds (default: wait as long as it takes)
 * --hub URL    default http://127.0.0.1:39700
 *
 * Exit: 0 events printed, 2 timed out (cursor printed), 1 error.
 */
import { parseArgs } from 'node:util';

const POLL_S = 50;
const { values } = parseArgs({
  options: {
    after: { type: 'string' },
    cr: { type: 'string' },
    all: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    timeout: { type: 'string', default: '0' },
    hub: { type: 'string', default: 'http://127.0.0.1:39700' },
  },
});

const timeout = Number(values.timeout);
if (!Number.isFinite(timeout) || timeout < 0) fail(`--timeout must be 0 or more seconds, got "${values.timeout}"`);
if (values.after !== undefined && !/^\d+$/.test(values.after)) fail(`--after must be a cursor, got "${values.after}"`);

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function get(params) {
  const url = new URL('/api/events', values.hub);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
  let res;
  try {
    res = await fetch(url);
  } catch (err) {
    fail(`can't reach the hub at ${values.hub}: ${err.cause?.code ?? err.message}`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) fail(`hub said ${res.status}: ${body.error ?? 'error'}`);
  return body;
}

function describe(e) {
  const who = e.by === 'user' ? 'owner' : 'agent';
  const where = e.file ? ` on ${e.file}:${e.line}` : '';
  const text = e.body ? `: ${e.body.replace(/\s+/g, ' ').slice(0, 200)}` : '';
  const thread = e.comment ? ` [thread ${e.comment}]` : '';
  switch (e.type) {
    case 'decision':
      return `CR-${e.cr}: ${who} ${e.decision === 'clear' ? 'cleared the decision' : e.decision === 'approved' ? 'approved' : 'requested changes'} (revision ${e.revision})`;
    case 'comment.added': return `CR-${e.cr}: ${who} commented${where}${thread}${text}`;
    case 'comment.replied': return `CR-${e.cr}: ${who} replied${thread}${text}`;
    case 'comment.edited': return `CR-${e.cr}: ${who} edited a comment${thread}${text}`;
    case 'comment.resolved': return `CR-${e.cr}: ${who} resolved${thread}`;
    case 'comment.reopened': return `CR-${e.cr}: ${who} reopened${thread}`;
    case 'comment.deleted': return `CR-${e.cr}: ${who} deleted a comment${thread}`;
    case 'cr.created': return `CR-${e.cr}: created: ${e.title}`;
    case 'revision.added': return `CR-${e.cr}: revision ${e.revision} added${e.note ? `: ${e.note}` : ''}`;
    default: return `CR-${e.cr}: ${e.type}`;
  }
}

const filter = { cr: values.cr, by: values.all ? undefined : 'user' };
let cursor = values.after ?? String((await get(filter)).cursor);
const deadline = timeout ? Date.now() + timeout * 1000 : Infinity;

for (;;) {
  const left = Math.ceil((deadline - Date.now()) / 1000);
  const result = await get({ ...filter, after: cursor, wait: String(Math.max(0, Math.min(POLL_S, left))) });
  cursor = String(result.cursor);
  if (result.events.length || Date.now() >= deadline) {
    if (values.json) {
      console.log(JSON.stringify(result));
    } else {
      for (const e of result.events) console.log(describe(e));
      if (!result.events.length) console.log('nothing yet');
      console.log(`cursor ${cursor}`);
    }
    process.exit(result.events.length ? 0 : 2);
  }
}

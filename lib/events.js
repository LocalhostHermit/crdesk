/*
 * Event log: everything that happens to the repo's CRs, appended to <DATA_DIR>/events.jsonl.
 * Each event has a `seq` (1, 2, ...) that callers use as a cursor: "what happened after N".
 *
 *   { seq, at, cr, type, by, ...details }
 *   type: cr.created | revision.added | decision | comment.added | comment.replied |
 *         comment.edited | comment.resolved | comment.reopened | comment.deleted
 *   by:   user (the owner) | agent
 */
import fs from 'node:fs';
import path from 'node:path';

export function openEvents(file) {
  const events = [];
  try {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (line.trim()) events.push(JSON.parse(line));
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const waiters = new Set();
  const listeners = new Set();
  const last = () => events.at(-1)?.seq ?? 0;

  function matching(after, filter) {
    return events.filter((e) => e.seq > after
      && (!filter.cr || e.cr === filter.cr)
      && (!filter.by || e.by === filter.by));
  }

  return {
    cursor: last,

    /** Record an event; returns it with its seq and time. */
    emit(event) {
      const e = { seq: last() + 1, at: new Date().toISOString(), ...event };
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, JSON.stringify(e) + '\n');
      events.push(e);
      for (const wake of waiters) wake();
      for (const listener of listeners) listener(e);
      return e;
    },

    /** Call `listener(event)` for every new event. */
    onEvent(listener) {
      listeners.add(listener);
    },

    /**
     * Events after `after` that match `filter` ({ cr?, by? }). If there are none, wait up to
     * `waitMs` for one. `cursor` is the latest seq looked at: pass it as `after` next time.
     */
    async after(after, filter = {}, waitMs = 0) {
      const deadline = Date.now() + waitMs;
      for (;;) {
        const found = matching(after, filter);
        const remaining = deadline - Date.now();
        if (found.length || remaining <= 0) return { cursor: Math.max(after, last()), events: found };
        await new Promise((resolve) => {
          const done = () => { clearTimeout(timer); waiters.delete(done); resolve(); };
          const timer = setTimeout(done, remaining);
          waiters.add(done);
        });
      }
    },
  };
}

/*
 * Reading the hub's decision streams (server-sent events): `wait` follows one CR's stream until
 * the owner decides, and `watch` follows the repo's stream for good, for an agent's background
 * monitor.
 */
import { NAME } from './name.js';

/** Each decision in a decision stream's body, as { cr, state, revision, sent, thread?, base? }, until it ends. */
export async function* decisions(body) {
  let buffer = '';
  const decoder = new TextDecoder();
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const message = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = message.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n');
      if (data) yield JSON.parse(data);
    }
  }
}

/** What `watch` prints for a decision: what happened, and where the comments are. */
export function watchLine({ cr, state, revision, sent, thread, base: crBase }, base) {
  const comments = `curl -s ${base}cr/${cr}/api/comments`;
  if (state === 'chat') return `${NAME}: the owner wrote to you in CR-${cr}'s chat (revision ${revision}). Read it and answer there: curl -s ${base}cr/${cr}/api/chat`;
  if (state === 'approved') return `${NAME}: the owner approved CR-${cr} (revision ${revision}).`;
  if (state === 'cancelled') return `${NAME}: CR-${cr} was cancelled. Move any CRs stacked on it onto its base ${crBase.slice(0, 12)} (git rebase --onto ${crBase.slice(0, 12)} <its head> <branch>) and add a revision to each with the new base.`;
  if (thread) return `${NAME}: the owner sent you a comment on CR-${cr} (revision ${revision}), at ${thread}. Read it: ${comments}`;
  if (sent) return `${NAME}: the owner sent more comments on CR-${cr} (revision ${revision}). Read them: ${comments}`;
  return `${NAME}: the owner requested changes on CR-${cr} (revision ${revision}). Read the comments: ${comments}`;
}

/**
 * Prints a line for each decision on any CR of `repo`, for good; with `agent`, only on the CRs that
 * agent session works on and those no session has. `port()` gives the hub's port at each try.
 * Quiet while the hub is down or doesn't serve the repo: it tries again every few seconds, so it
 * carries on when the hub restarts.
 */
export async function watch(repo, port, agent = null, print = console.log) {
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (;;) {
    const hub = `http://127.0.0.1:${port()}`;
    try {
      const site = (await (await fetch(`${hub}/api/repos`)).json()).find((r) => r.path === repo);
      if (!site) {
        await pause(15_000);
        continue;
      }
      const only = agent ? `?agent=${encodeURIComponent(agent)}` : '';
      const res = await fetch(`${hub}${site.url}api/decisions${only}`);
      if (!res.ok) throw new Error(`hub said ${res.status}`);
      for await (const decision of decisions(res.body)) print(watchLine(decision, `${hub}${site.url}`));
    } catch {
      // the hub is down or restarting: try again shortly
    }
    await pause(5_000);
  }
}

/*
 * CR store: change requests the agent creates through the API, kept on disk in the reviewed repo.
 *
 *   <repo>/<DATA_DIR>/crs/NNN/
 *     cr.json          id, title, status (open | shipped | cancelled), createdAt, revisions[{n, base, head, ...}],
 *                      decision?, shippedAt?, cancelledAt?, threadSentAt? ({ comment id: when that one thread was
 *                      sent alone }), sentAt? (the owner's comments were last sent to the
 *                      agent: Request changes or Send to agent), agentReadAt? (the agent last read
 *                      the comments)
 *     description.md   what the agent wrote (latest)
 *     guide.md         the walkthrough for the latest revision, if the agent sent one
 *     rev-N.patch      the diff of revision N, saved when the revision was added
 *
 * Every revision also gets two hidden refs (<REF_PREFIX>/NNN/rev-N/base and .../head), so git
 * keeps those commits even if the branches they came from are rebased or deleted.
 *
 * `onDecision(cr)` is called after the owner's decision is written.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, REF_PREFIX } from './name.js';
import * as git from './git.js';
import * as data from './datafs.js';

export const LIMITS = { title: 200, description: 100_000, guide: 200_000, note: 10_000, base: 256, head: 256 };

/** A request the caller can fix (bad input, unknown CR); the API turns it into a 4xx. */
export class StoreError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// A CR id: 3+ digits (001). Checked before an id from a URL becomes a folder name.
const CR_ID = /^\d{3,}$/;
// A full commit id (SHA-1 or SHA-256), as saved in cr.json.
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/**
 * Why a parsed cr.json can't be used, or null. cr.json can arrive in a commit, so its commit ids
 * and revision numbers are checked before they reach git or a file name.
 */
function invalid(id, cr) {
  if (!cr || typeof cr !== 'object' || Array.isArray(cr)) return 'not an object';
  if (cr.id !== id) return `id is not ${id}`;
  if (!Array.isArray(cr.revisions) || cr.revisions.length === 0) return 'no revisions';
  for (const [i, rev] of cr.revisions.entries()) {
    if (!rev || rev.n !== i + 1) return `revision ${i + 1} is numbered ${JSON.stringify(rev?.n)}`;
    if (!COMMIT.test(rev.base) || !COMMIT.test(rev.head)) return `revision ${rev.n} has a base or head that isn't a commit id`;
  }
  return null;
}


function checkText(name, value, { required }) {
  if (value === undefined || value === null) {
    if (required) throw new StoreError(400, `${name} is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw new StoreError(400, `${name} must be a string`);
  if (required && value.trim() === '') throw new StoreError(400, `${name} must not be empty`);
  if (value.length > LIMITS[name]) throw new StoreError(400, `${name} is longer than ${LIMITS[name]} characters`);
  return value;
}

export function openStore(repo, onDecision = () => {}) {
  const root = path.join(repo, DATA_DIR, 'crs');
  const dir = (id) => path.join(root, id);
  let queue = Promise.resolve(); // writes run one at a time

  // The data folder goes through ./datafs.js; a symlink in the way is reported as a 422.
  const linked = (err) => { throw err instanceof data.LinkError ? new StoreError(422, err.message) : err; };
  const readFile = (file) => data.readFile(repo, file).catch(linked);
  const writeAtomic = (file, text) => data.writeAtomic(repo, file, text).catch(linked);
  const mkdir = (folder, options) => data.mkdir(repo, folder, options).catch(linked);
  const readdir = (folder) => data.readdir(repo, folder).catch(linked);

  function serial(fn) {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  }

  async function readCr(id) {
    if (!CR_ID.test(id)) throw new StoreError(404, `no CR ${id}`);
    try {
      const cr = JSON.parse(await readFile(path.join(dir(id), 'cr.json')));
      const why = invalid(id, cr);
      if (why) throw new StoreError(422, `CR ${id}: cr.json can't be used (${why})`);
      return cr;
    } catch (err) {
      if (err.code === 'ENOENT') throw new StoreError(404, `no CR ${id}`);
      if (err instanceof SyntaxError) throw new StoreError(422, `CR ${id}: cr.json isn't valid JSON`);
      throw err;
    }
  }

  // The ids of the CRs on disk, from the folder names in crs/, sorted (001, 002, ...).
  async function existingIds() {
    try {
      return (await readdir(root)).filter((n) => CR_ID.test(n)).sort((a, b) => Number(a) - Number(b));
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  /** Resolve base and head and check they make a reviewable change: the commits and the diff. */
  async function resolveRange(base, head) {
    const baseRef = checkText('base', base, { required: true });
    const headRef = checkText('head', head, { required: true });
    const baseCommit = await git.resolveCommit(repo, baseRef);
    if (!baseCommit) throw new StoreError(400, `base "${baseRef}" is not a commit in this repo`);
    const headCommit = await git.resolveCommit(repo, headRef);
    if (!headCommit) throw new StoreError(400, `head "${headRef}" is not a commit in this repo`);
    if (!(await git.isAncestor(repo, baseCommit, headCommit))) {
      throw new StoreError(400, `base "${baseRef}" is not an ancestor of head "${headRef}"`);
    }
    const patch = await git.diff(repo, baseCommit, headCommit);
    if (patch === '') throw new StoreError(400, `no changes between "${baseRef}" and "${headRef}"`);
    return { baseRef, headRef, baseCommit, headCommit, patch };
  }

  /** Save a resolved range as revision n: its patch and hidden refs. */
  async function saveRevision(id, n, { baseRef, headRef, baseCommit, headCommit, patch }, note) {
    await writeAtomic(path.join(dir(id), `rev-${n}.patch`), patch);
    await git.updateRef(repo, `${REF_PREFIX}/${id}/rev-${n}/base`, baseCommit);
    await git.updateRef(repo, `${REF_PREFIX}/${id}/rev-${n}/head`, headCommit);
    return {
      n,
      base: baseCommit,
      head: headCommit,
      baseRef,
      headRef,
      note: note ?? null,
      createdAt: new Date().toISOString(),
      ...(await git.diffStat(repo, baseCommit, headCommit)),
    };
  }

  return {
    root,

    /** Every CR, leaving out any whose cr.json can't be used. */
    async list() {
      const all = await Promise.allSettled((await existingIds()).map(readCr));
      return all.flatMap((r) => {
        if (r.status === 'fulfilled') return [r.value];
        if (r.reason instanceof StoreError && r.reason.status === 422) return [];
        throw r.reason;
      });
    },

    get: readCr,

    async description(id) {
      await readCr(id);
      return readFile(path.join(dir(id), 'description.md'));
    },

    /** The walkthrough, or null if there is none. */
    async guide(id) {
      await readCr(id);
      try {
        return await readFile(path.join(dir(id), 'guide.md'));
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },

    /** Replace the walkthrough with { guide }. */
    setGuide(id, input) {
      return serial(async () => {
        await readCr(id);
        const guide = checkText('guide', input?.guide, { required: true });
        await writeAtomic(path.join(dir(id), 'guide.md'), guide);
        return readCr(id);
      });
    },

    /**
     * The port of the server the agent runs to show what the CR makes ({ port }), or none
     * ({ port: null }). The hub shows it through its preview port.
     */
    setPreview(id, input) {
      return serial(async () => {
        const cr = await readCr(id);
        const port = input?.port;
        if (port === null) delete cr.preview;
        else if (Number.isInteger(port) && port >= 1 && port <= 65535) cr.preview = { port };
        else throw new StoreError(400, 'port must be a number from 1 to 65535, or null to remove the preview');
        await writeAtomic(path.join(dir(id), 'cr.json'), JSON.stringify(cr, null, 2) + '\n');
        return cr;
      });
    },

    async patch(id, n) {
      const cr = await readCr(id);
      if (!cr.revisions.some((r) => r.n === n)) throw new StoreError(404, `CR ${id} has no revision ${n}`);
      return readFile(path.join(dir(id), `rev-${n}.patch`));
    },

    /** New CR from { title, description, base, head, id?, guide? }. Without id, the next free number. */
    create(input) {
      return serial(async () => {
        const title = checkText('title', input?.title, { required: true });
        const description = checkText('description', input?.description, { required: true });
        const guide = checkText('guide', input?.guide, { required: false });

        await mkdir(root, { recursive: true });
        const existing = await existingIds();
        let id;
        if (input.id !== undefined) {
          if (typeof input.id !== 'string' || !CR_ID.test(input.id)) {
            throw new StoreError(400, 'id must be 3 or more digits, like "012"');
          }
          if (existing.some((e) => Number(e) === Number(input.id))) {
            throw new StoreError(409, `CR ${input.id} already exists`);
          }
          id = input.id;
        } else {
          const last = existing.at(-1);
          id = String(last ? Number(last) + 1 : 1).padStart(3, '0');
        }
        await mkdir(dir(id)); // fails if it somehow exists: never overwrite a CR

        try {
          const rev = await saveRevision(id, 1, await resolveRange(input.base, input.head));
          const cr = { id, title, status: 'open', createdAt: rev.createdAt, revisions: [rev] };
          await writeAtomic(path.join(dir(id), 'description.md'), description);
          if (guide !== undefined) await writeAtomic(path.join(dir(id), 'guide.md'), guide);
          await writeAtomic(path.join(dir(id), 'cr.json'), JSON.stringify(cr, null, 2) + '\n');
          return cr;
        } catch (err) {
          await fs.rm(dir(id), { recursive: true, force: true }); // don't leave a half-made CR
          throw err;
        }
      });
    },

    /**
     * New revision of an open CR from { head, base?, note?, description?, guide? }.
     * base defaults to the previous revision's base ref; pass it when the base moved
     * (e.g. an earlier CR in a stack was changed).
     *
     * A restack (new commits, but the same changes as the latest revision: equal patch-ids) adds
     * no revision: the latest one moves to the new commits and keeps its number and the owner's
     * decision. The returned CR then has `restacked: true`.
     */
    addRevision(id, input) {
      return serial(async () => {
        const cr = await readCr(id);
        if (cr.status !== 'open') throw new StoreError(409, `CR ${id} is ${cr.status}`);
        const note = checkText('note', input?.note, { required: false });
        const description = checkText('description', input?.description, { required: false });
        const guide = checkText('guide', input?.guide, { required: false });
        const prev = cr.revisions.at(-1);

        const base = input?.base ?? prev.baseRef;
        const baseCommit = await git.resolveCommit(repo, base);
        const headCommit = await git.resolveCommit(repo, input?.head);
        if (baseCommit === prev.base && headCommit === prev.head) {
          throw new StoreError(409, `nothing new: revision ${prev.n} already has these commits`);
        }

        const range = await resolveRange(base, input?.head);
        const prevPatch = await readFile(path.join(dir(id), `rev-${prev.n}.patch`));
        const restack = (await git.patchId(repo, range.patch)) === (await git.patchId(repo, prevPatch));
        if (restack) {
          const moved = await saveRevision(id, prev.n, range, prev.note);
          cr.revisions[cr.revisions.length - 1] = { ...moved, createdAt: prev.createdAt, restackedAt: new Date().toISOString() };
          if (cr.decision?.revision === prev.n) cr.decision.head = moved.head;
        } else {
          cr.revisions.push(await saveRevision(id, prev.n + 1, range, note));
        }
        if (description !== undefined) await writeAtomic(path.join(dir(id), 'description.md'), description);
        if (guide !== undefined) await writeAtomic(path.join(dir(id), 'guide.md'), guide);
        await writeAtomic(path.join(dir(id), 'cr.json'), JSON.stringify(cr, null, 2) + '\n');
        return restack ? { ...cr, restacked: true } : cr;
      });
    },

    /**
     * Back to review without a new revision, after the agent answered "changes requested" with
     * replies only. Clears only a "changes" decision on the latest revision; `answered(decision)`
     * must say the agent has replied since it was made. An approval is never touched, so an
     * owner who approved meanwhile keeps their approval.
     */
    readyForReview(id, answered) {
      return serial(async () => {
        const cr = await readCr(id);
        const d = cr.decision;
        if (d?.state !== 'changes' || d.revision !== cr.revisions.at(-1).n) return cr;
        if (!(await answered(d))) {
          throw new StoreError(409, `reply to the owner's comments on CR ${id} first, or add a revision`);
        }
        delete cr.decision;
        await writeAtomic(path.join(dir(id), 'cr.json'), JSON.stringify(cr, null, 2) + '\n');
        return cr;
      });
    },

    /** The agent pushed this approved CR; after this it takes no revisions or decisions. */
    ship(id) {
      return serial(async () => {
        const cr = await readCr(id);
        if (cr.status === 'shipped') return cr;
        if (cr.status === 'cancelled') throw new StoreError(409, `CR ${id} is cancelled: reopen it first`);
        if (reviewState(cr) !== 'approved') {
          throw new StoreError(409, `CR ${id} isn't approved at its latest revision, so it can't be shipped`);
        }
        cr.status = 'shipped';
        cr.shippedAt = new Date().toISOString();
        await writeAtomic(path.join(dir(id), 'cr.json'), JSON.stringify(cr, null, 2) + '\n');
        return cr;
      });
    },

    /**
     * The CR won't ship: it leaves review until reopened, and takes no revisions or decisions.
     * Its comments and decision stay. A shipped CR can't be cancelled.
     */
    cancel(id) {
      return serial(async () => {
        const cr = await readCr(id);
        if (cr.status === 'cancelled') return cr;
        if (cr.status === 'shipped') throw new StoreError(409, `CR ${id} is shipped`);
        cr.status = 'cancelled';
        cr.cancelledAt = new Date().toISOString();
        await writeAtomic(path.join(dir(id), 'cr.json'), JSON.stringify(cr, null, 2) + '\n');
        onDecision(cr);
        return cr;
      });
    },

    /** A cancelled CR comes back to review, in the state it had. */
    reopen(id) {
      return serial(async () => {
        const cr = await readCr(id);
        if (cr.status === 'open') return cr;
        if (cr.status !== 'cancelled') throw new StoreError(409, `CR ${id} is ${cr.status}`);
        cr.status = 'open';
        delete cr.cancelledAt;
        await writeAtomic(path.join(dir(id), 'cr.json'), JSON.stringify(cr, null, 2) + '\n');
        return cr;
      });
    },

    /**
     * The agent session `agent` worked on this CR (created it, added a revision, replied or said
     * it's ready): it's kept as the CR's agent, so only that session hears its decisions.
     */
    claim(id, agent) {
      return serial(async () => {
        const cr = await readCr(id);
        if (cr.agent === agent) return cr;
        cr.agent = agent;
        await writeAtomic(path.join(dir(id), 'cr.json'), JSON.stringify(cr, null, 2) + '\n');
        return cr;
      });
    },

    /** The agent read this CR's comments: the time they were read is kept as agentReadAt. */
    markRead(id) {
      return serial(async () => {
        const cr = await readCr(id);
        cr.agentReadAt = new Date().toISOString();
        await writeAtomic(path.join(dir(id), 'cr.json'), JSON.stringify(cr, null, 2) + '\n');
        return cr;
      });
    },

    /**
     * The owner's decision from { decision: 'approved' | 'changes' | 'send' | 'thread' | 'clear', revision }.
     * `revision` must be the latest, so a decision always refers to what the owner saw.
     * "changes" sends the owner's comments to the agent; "send" sends the ones added after that,
     * while changes are still requested on the latest revision (it renews the decision, so the
     * agent hears it like a new "changes"). "thread" sends one thread (`comment`, its id, and
     * `where`, its file and line) and requests changes, leaving the owner's other comments unsent:
     * its time goes in `threadSentAt` under the comment's id.
     */
    decide(id, input) {
      return serial(async () => {
        const cr = await readCr(id);
        if (cr.status !== 'open') throw new StoreError(409, `CR ${id} is ${cr.status}`);
        const decision = input?.decision;
        if (!['approved', 'changes', 'send', 'thread', 'clear'].includes(decision)) {
          throw new StoreError(400, 'decision must be "approved", "changes", "send", "thread" or "clear"');
        }
        if (decision === 'thread' && (typeof input.comment !== 'string' || typeof input.where !== 'string')) {
          throw new StoreError(400, '"thread" needs the comment it sends');
        }
        if (decision === 'clear') {
          delete cr.decision;
        } else {
          const latest = cr.revisions.at(-1);
          if (input.revision !== latest.n) {
            throw new StoreError(409, `CR ${id} is at revision ${latest.n}; reload and review it`);
          }
          if (decision === 'send' && reviewState(cr) !== 'changes') {
            throw new StoreError(409, `CR ${id} has no changes requested on revision ${latest.n}: request changes instead`);
          }
          const at = new Date().toISOString();
          const state = decision === 'send' || decision === 'thread' ? 'changes' : decision;
          const extra = decision === 'send' ? { sent: true } : decision === 'thread' ? { thread: { id: input.comment, where: input.where } } : {};
          cr.decision = { state, revision: latest.n, head: latest.head, at, ...extra };
          if (decision === 'thread') cr.threadSentAt = { ...cr.threadSentAt, [input.comment]: at };
          else if (state === 'changes') cr.sentAt = at;
        }
        await writeAtomic(path.join(dir(id), 'cr.json'), JSON.stringify(cr, null, 2) + '\n');
        onDecision(cr);
        return cr;
      });
    },
  };
}

/** pending | approved | stale (approved an older revision) | changes */
export function reviewState(cr) {
  const d = cr.decision;
  const current = d?.revision === cr.revisions.at(-1).n;
  if (!d || (d.state === 'changes' && !current)) return 'pending';
  if (d.state === 'changes') return 'changes';
  return current ? 'approved' : 'stale';
}

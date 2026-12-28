/*
 * The install check-in at https://crdesk.dev/api/ping. A running hub sends one a day.
 *
 * A check-in is counted only if:
 * - its User-Agent is `crdesk/<version>`, with the version from its body;
 * - that version is a crdesk release from 0.5.3 on: listed in the `versions` table, or confirmed
 *   by its GitHub release page and then added to the table;
 * - its id is one this Worker signed. The first check-in has no id: the Worker makes a random
 *   one, signs it with ID_KEY (a Cloudflare secret) and returns `<uuid>.<signature>`.
 *
 * Each id has one row: version, OS, architecture, and the first and last day it checked in.
 * Nothing else is kept: no IP address, no time of day, nothing about repos or reviews.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SIGNED_ID = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/;
const VERSION = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
// The first version with the check-in: older ones are refused without asking GitHub.
const FIRST_VERSION = [0, 5, 3];
const RELEASE_PAGE = (version) => `https://github.com/LocalhostHermit/crdesk/releases/tag/v${version}`;
// After GitHub says a version isn't released, wait this long before asking about it again.
const RECHECK_MS = 60 * 1000;
const OS = new Set(['linux', 'darwin', 'win32']);
const ARCH = new Set(['x64', 'arm64']);
const MAX_BODY = 1024;

const UPSERT = `INSERT INTO installs (id, version, os, arch, first_seen, last_seen)
  VALUES (?1, ?2, ?3, ?4, ?5, ?5)
  ON CONFLICT (id) DO UPDATE SET version = ?2, os = ?3, arch = ?4, last_seen = ?5`;

const KNOWN = 'SELECT 1 FROM versions WHERE version = ?1';
const ADD_VERSION = 'INSERT OR IGNORE INTO versions (version) VALUES (?1)';

const notReleased = new Map();

/** Asks GitHub whether `version` was released: its release page answers 200. */
async function onGitHub(version) {
  const res = await fetch(RELEASE_PAGE(version), { method: 'HEAD', redirect: 'manual' });
  return res.status === 200;
}

/**
 * True if `version` is a crdesk release from 0.5.3 on:
 * - listed in the versions table, or
 * - confirmed by GitHub, and then added to the table.
 * Made-up versions can't make the Worker ask GitHub on every request: after a no, it waits
 * RECHECK_MS before asking about that version again.
 */
async function released(db, version, { now = Date.now, isReleased = onGitHub } = {}) {
  const parts = version.match(VERSION).slice(1).map(Number);
  const tooOld = parts.findIndex((n, i) => n !== FIRST_VERSION[i]);
  if (tooOld !== -1 && parts[tooOld] < FIRST_VERSION[tooOld]) return false;
  if (await db.prepare(KNOWN).bind(version).first()) return true;
  if (now() - (notReleased.get(version) ?? -Infinity) < RECHECK_MS) return false;
  let ok = false;
  try {
    ok = await isReleased(version);
  } catch {
    ok = false;
  }
  if (!ok) {
    if (notReleased.size > 1000) notReleased.clear();
    notReleased.set(version, now());
    return false;
  }
  await db.prepare(ADD_VERSION).bind(version).run();
  return true;
}

const answer = (status, text) => new Response(text, { status, headers: { 'content-type': 'text/plain' } });

const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

function hmacKey(secret) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** The uuid of a `<uuid>.<signature>` id signed with ID_KEY, or null. */
async function verified(id, key) {
  const match = typeof id === 'string' && id.match(SIGNED_ID);
  if (!match || !UUID.test(match[1])) return null;
  const ok = await crypto.subtle.verify('HMAC', key, fromBase64url(match[2]), new TextEncoder().encode(match[1]));
  return ok ? match[1] : null;
}

export default {
  async fetch(request, env, { today = () => new Date().toISOString().slice(0, 10), now, isReleased } = {}) {
    if (new URL(request.url).pathname !== '/api/ping') return answer(404, 'not found');
    if (request.method !== 'POST') return new Response('use POST', { status: 405, headers: { allow: 'POST' } });
    if (!env.ID_KEY) return answer(503, 'not set up');
    const text = await request.text();
    if (text.length > MAX_BODY) return answer(413, 'too large');
    let checkIn;
    try {
      checkIn = JSON.parse(text);
    } catch {
      return answer(400, 'not JSON');
    }
    const { id, version, os, arch } = checkIn ?? {};
    if (!VERSION.test(version) || !OS.has(os) || !ARCH.has(arch)) return answer(400, 'not a check-in');
    // Anyone can copy this header. It turns away scanners and requests not written for crdesk.
    if (request.headers.get('user-agent') !== `crdesk/${version}`) return answer(400, 'not crdesk');
    if (!(await released(env.DB, version, { now, isReleased }))) return answer(400, 'not a released version');
    const key = await hmacKey(env.ID_KEY);
    if (id === undefined) {
      const uuid = crypto.randomUUID();
      const signature = base64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(uuid)));
      await env.DB.prepare(UPSERT).bind(uuid, version, os, arch, today()).run();
      return Response.json({ id: `${uuid}.${signature}` });
    }
    const uuid = await verified(id, key);
    if (!uuid) return answer(403, 'unknown id');
    await env.DB.prepare(UPSERT).bind(uuid, version, os, arch, today()).run();
    return new Response(null, { status: 204 });
  },
};

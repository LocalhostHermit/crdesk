/*
 * Active installs: the daily ping to crdesk.dev, which worker/ counts.
 *
 * - Once a day while the hub runs, it sends the version, OS and architecture, with this
 *   install's id. The first ping has no id: crdesk.dev answers with one, which is saved.
 * - Nothing about repos, reviews or the user is sent.
 * - Off with DO_NOT_TRACK=1, CRDESK_NO_TELEMETRY=1, `crdesk telemetry off`, or in CI.
 * - The id and the setting are in telemetry.json in the state folder, which `uninstall` deletes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { NAME, STATE_DIR } from './name.js';

export const TELEMETRY_FILE = path.join(STATE_DIR, 'telemetry.json');
export const PING_URL = 'https://crdesk.dev/api/ping';
const HOUR_MS = 60 * 60 * 1000;
const SIGNED_ID = /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/;

const set = (value) => value !== undefined && value !== '' && value !== '0' && value.toLowerCase() !== 'false';

function read(file) {
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}

function write(file, saved) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(saved, null, 2) + '\n');
}

/** Why the ping is off ("DO_NOT_TRACK is set", ...), or null when it's on. */
export function offBecause({ env = process.env, file = TELEMETRY_FILE } = {}) {
  if (set(env.DO_NOT_TRACK)) return 'DO_NOT_TRACK is set';
  if (set(env.CRDESK_NO_TELEMETRY)) return 'CRDESK_NO_TELEMETRY is set';
  if (set(env.CI)) return 'CI is set';
  if (read(file).off === true) return `you turned it off ("${NAME} telemetry on" turns it back on)`;
  return null;
}

/** `crdesk telemetry off` / `on`: saved in telemetry.json. */
export function setOff(off, file = TELEMETRY_FILE) {
  const saved = read(file);
  if (off) saved.off = true;
  else delete saved.off;
  write(file, saved);
}

/**
 * The one-time notice `up` and `start` print, or null once it has been shown or while the
 * ping is off.
 */
export function firstNotice({ env = process.env, file = TELEMETRY_FILE } = {}) {
  if (offBecause({ env, file })) return null;
  const saved = read(file);
  if (saved.noticed) return null;
  write(file, { ...saved, noticed: true });
  return `note: once a day the hub sends ${new URL(PING_URL).host} a random install id, its version, OS and CPU type,\n`
    + `      so we can count active installs. Nothing about your code or reviews. "${NAME} telemetry off"\n`
    + `      or DO_NOT_TRACK=1 turns it off; https://crdesk.dev/privacy has the details.`;
}

/**
 * Sends the ping if it's on and none was sent today (UTC), and keeps the day it was sent.
 * Errors are swallowed: the hub works the same whether it gets through or not.
 */
export async function ping({ version, env = process.env, file = TELEMETRY_FILE, fetch = globalThis.fetch, now = Date.now, platform = process.platform, arch = process.arch } = {}) {
  if (offBecause({ env, file })) return false;
  const saved = read(file);
  const today = new Date(now()).toISOString().slice(0, 10);
  if (saved.sentOn === today) return false;
  const id = typeof saved.id === 'string' && SIGNED_ID.test(saved.id) ? saved.id : undefined;
  write(file, { ...saved, sentOn: today });
  try {
    const res = await fetch(PING_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': `crdesk/${version}` },
      body: JSON.stringify({ id, version, os: platform, arch }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!id && res.ok) {
      const given = (await res.json())?.id;
      if (typeof given === 'string' && SIGNED_ID.test(given)) write(file, { ...read(file), id: given });
    } else if (id && res.status === 403) {
      // crdesk.dev no longer knows this id: ask for a new one next time
      const { id: _, ...rest } = read(file);
      write(file, rest);
    }
  } catch {
    // offline, blocked or not answering: try again tomorrow
  }
  return true;
}

/** Pings now, then looks each hour for a new day, while the process runs. */
export function startPings(options) {
  ping(options);
  setInterval(() => ping(options), HOUR_MS).unref();
}

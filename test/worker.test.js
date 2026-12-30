import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/src/index.js';
import { ping as sendPing } from '../lib/telemetry.js';
import os from 'node:os';
import path from 'node:path';

/** D1's prepare/bind/run/first on an in-memory SQLite database with the Worker's schema. */
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  return {
    db,
    prepare: (sql) => ({
      bind: (...args) => ({
        run: async () => db.prepare(sql).run(...args),
        first: async () => db.prepare(sql).get(...args) ?? null,
      }),
    }),
  };
}

/** GitHub, as far as the tests are concerned: these versions are released. */
const RELEASED = new Set(['0.5.3', '0.5.4', '0.6.0']);
const github = { calls: [], isReleased: async (v) => { github.calls.push(v); return RELEASED.has(v); } };
const at = (day, extra = {}) => ({ today: () => day, isReleased: github.isReleased, ...extra });

const KEY = 'test-key-not-the-real-one';
const ping = (body, { method = 'POST', path = '/api/ping', agent = `crdesk/${body?.version}` } = {}) => new Request(`https://crdesk.dev${path}`, {
  method,
  headers: agent ? { 'user-agent': agent } : {},
  body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
});
const rows = (DB) => DB.db.prepare('SELECT * FROM installs ORDER BY first_seen').all().map((r) => ({ ...r }));

test('the first ping gets a signed id; later ones send it and update the same row', async () => {
  const DB = d1();
  const env = { DB, ID_KEY: KEY };
  let res = await worker.fetch(ping({ version: '0.5.3', os: 'linux', arch: 'x64' }), env, at('2026-12-27'));
  assert.equal(res.status, 200);
  const { id } = await res.json();
  assert.match(id, /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
  res = await worker.fetch(ping({ id, version: '0.5.4', os: 'linux', arch: 'x64' }), env, at('2026-12-29'));
  assert.equal(res.status, 204);
  assert.deepEqual(rows(DB), [
    { id: id.split('.')[0], version: '0.5.4', os: 'linux', arch: 'x64', first_seen: '2026-12-27', last_seen: '2026-12-29' },
  ]);
});

test('ids the Worker did not sign are refused and store nothing', async () => {
  const DB = d1();
  const env = { DB, ID_KEY: KEY };
  const good = { version: '0.5.3', os: 'darwin', arch: 'arm64' };
  const { id } = await (await worker.fetch(ping(good), env, at('2026-12-27'))).json();
  const [uuid, signature] = id.split('.');
  const other = await (await worker.fetch(ping(good), { DB: d1(), ID_KEY: 'another key' }, at('2026-12-27'))).json();
  // The first character: the last one of a 32-byte signature carries 2 unused bits, so changing it
  // can decode to the same bytes.
  const flipped = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
  for (const bad of [uuid, `${crypto.randomUUID()}.${signature}`, `${uuid}.${flipped}`, other.id, 'x', 42, null]) {
    assert.equal((await worker.fetch(ping({ ...good, id: bad }), env, at('2026-12-27'))).status, 403, String(bad));
  }
  assert.equal(rows(DB).length, 1);
});

test('anything but a well-formed ping is refused and stores nothing', async () => {
  const DB = d1();
  const env = { DB, ID_KEY: KEY };
  const good = { version: '0.5.3', os: 'darwin', arch: 'arm64' };
  const cases = [
    [ping('not json'), 400],
    [ping(null), 400],
    [ping({ ...good, version: 'latest' }), 400],
    [ping({ ...good, version: '0.5.3-dev' }), 400],
    [ping({ ...good, os: 'freebsd' }), 400],
    [ping({ ...good, arch: 'ia32' }), 400],
    [ping({ ...good, extra: 'x'.repeat(2000) }), 413],
    [ping(good, { agent: null }), 400],
    [ping(good, { agent: 'curl/8.5.0' }), 400],
    [ping(good, { agent: 'crdesk/0.5.2' }), 400],
    [ping(good, { method: 'GET' }), 405],
    [ping(good, { path: '/api/other' }), 404],
  ];
  for (const [request, status] of cases) {
    assert.equal((await worker.fetch(request, env, at('2026-12-27'))).status, status);
  }
  assert.equal((await worker.fetch(ping(good), { DB }, at('2026-12-27'))).status, 503);
  assert.equal(rows(DB).length, 0);
});

test('only released versions are counted: known ones from the table, new ones once GitHub confirms them', async () => {
  const DB = d1();
  const env = { DB, ID_KEY: KEY };
  const check = (version, extra) => worker.fetch(ping({ version, os: 'linux', arch: 'x64' }), env, at('2026-12-27', extra));
  const versions = () => DB.db.prepare('SELECT version FROM versions ORDER BY version').all().map((r) => r.version);
  github.calls = [];
  // From before the ping, or never released: refused. Older ones don't even reach GitHub.
  assert.equal((await check('0.5.2')).status, 400);
  assert.equal((await check('0.4.9')).status, 400);
  assert.equal((await check('9.9.9')).status, 400);
  assert.deepEqual(github.calls, ['9.9.9']);
  // A new release is asked about once, then remembered.
  assert.equal((await check('0.6.0')).status, 200);
  assert.equal((await check('0.6.0')).status, 200);
  assert.deepEqual(github.calls, ['9.9.9', '0.6.0']);
  assert.deepEqual(versions(), ['0.6.0']);
  // A version GitHub denied isn't asked about again for a minute; after that it is.
  let clock = Date.now();
  const now = () => clock;
  github.calls = [];
  assert.equal((await check('7.7.7', { now })).status, 400);
  assert.equal((await check('7.7.7', { now })).status, 400);
  clock += 61_000;
  assert.equal((await check('7.7.7', { now })).status, 400);
  assert.deepEqual(github.calls, ['7.7.7', '7.7.7']);
  // GitHub not answering counts as not released.
  assert.equal((await check('0.5.4', { isReleased: async () => { throw new Error('down'); } })).status, 400);
  assert.equal(rows(DB).length, 2);
});

test("crdesk's own ping and the Worker work together", async () => {
  const DB = d1();
  const env = { DB, ID_KEY: KEY };
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'telemetry-')), 'telemetry.json');
  let day = '2026-12-27';
  const fetch = (url, init) => worker.fetch(new Request(url, init), env, at(day));
  const opts = { version: '0.5.3', env: {}, file, fetch, now: () => Date.parse(`${day}T12:00:00Z`), platform: 'win32', arch: 'arm64' };
  await sendPing(opts);
  day = '2026-12-28';
  await sendPing(opts);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(rows(DB), [
    { id: saved.id.split('.')[0], version: '0.5.3', os: 'win32', arch: 'arm64', first_seen: '2026-12-27', last_seen: '2026-12-28' },
  ]);
});

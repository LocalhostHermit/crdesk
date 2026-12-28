import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PING_URL, ping, firstNotice, offBecause, setOff } from '../lib/telemetry.js';

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'telemetry-')), 'state', 'telemetry.json');
const ON = {};

test('the ping is off with DO_NOT_TRACK, CRDESK_NO_TELEMETRY, in CI, or when turned off', () => {
  const file = tmpFile();
  assert.equal(offBecause({ env: ON, file }), null);
  assert.match(offBecause({ env: { DO_NOT_TRACK: '1' }, file }), /DO_NOT_TRACK/);
  assert.match(offBecause({ env: { CRDESK_NO_TELEMETRY: 'true' }, file }), /CRDESK_NO_TELEMETRY/);
  assert.match(offBecause({ env: { CI: 'true' }, file }), /CI/);
  assert.equal(offBecause({ env: { DO_NOT_TRACK: '0', CI: 'false' }, file }), null);
  setOff(true, file);
  assert.match(offBecause({ env: ON, file }), /turned it off/);
  setOff(false, file);
  assert.equal(offBecause({ env: ON, file }), null);
});

test('it asks for an id on the first ping, then sends that id once a UTC day', async () => {
  const file = tmpFile();
  const sent = [];
  const GIVEN = `${'3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b'}.${'a'.repeat(43)}`;
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(init.headers['user-agent'], 'crdesk/0.5.3');
    sent.push({ url, ...body });
    return body.id ? new Response(null, { status: 204 }) : Response.json({ id: GIVEN });
  };
  let at = Date.parse('2026-12-27T10:00:00Z');
  const opts = { version: '0.5.3', env: ON, file, fetch, now: () => at, platform: 'linux', arch: 'x64' };
  assert.equal(await ping(opts), true);
  at += 6 * 3600_000;
  assert.equal(await ping(opts), false);
  at = Date.parse('2026-12-28T00:30:00Z');
  assert.equal(await ping(opts), true);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0], { url: PING_URL, version: '0.5.3', os: 'linux', arch: 'x64' });
  assert.deepEqual(sent[1], { url: PING_URL, id: GIVEN, version: '0.5.3', os: 'linux', arch: 'x64' });
});

test('an id crdesk.dev refuses is dropped, so the next day asks for a new one', async () => {
  const file = tmpFile();
  const GIVEN = `${'3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b'}.${'a'.repeat(43)}`;
  let at = Date.parse('2026-12-27T10:00:00Z');
  const sent = [];
  const answers = [Response.json({ id: GIVEN }), new Response('unknown id', { status: 403 }), Response.json({ id: GIVEN })];
  const fetch = async (url, init) => { sent.push(JSON.parse(init.body).id); return answers.shift(); };
  const opts = { version: '0.5.3', env: ON, file, fetch, now: () => at };
  for (let day = 0; day < 3; day++, at += 24 * 3600_000) await ping(opts);
  assert.deepEqual(sent, [undefined, GIVEN, undefined]);
});

test('nothing is sent or saved while it is off, and a failed send does no harm', async () => {
  const file = tmpFile();
  let calls = 0;
  const fetch = async () => { calls++; throw new Error('offline'); };
  assert.equal(await ping({ version: '0.5.3', env: { DO_NOT_TRACK: '1' }, file, fetch }), false);
  assert.equal(calls, 0);
  assert.equal(fs.existsSync(file), false);
  assert.equal(await ping({ version: '0.5.3', env: ON, file, fetch }), true);
  assert.equal(calls, 1);
});

test('the notice is shown once, and not while the ping is off', () => {
  const file = tmpFile();
  assert.equal(firstNotice({ env: { DO_NOT_TRACK: '1' }, file }), null);
  assert.match(firstNotice({ env: ON, file }), /telemetry off/);
  assert.equal(firstNotice({ env: ON, file }), null);
});

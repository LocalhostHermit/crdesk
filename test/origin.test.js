import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refusal } from '../lib/origin.js';

const tailnet = async () => 'box.tail1234.ts.net';
const req = (path, { method = 'GET', ...headers } = {}) =>
  new Request(`http://127.0.0.1:39700${path}`, { method, headers: { host: '127.0.0.1:39700', ...headers } });

test('requests without browser headers are answered: curl, agents, the CLI', async () => {
  assert.equal(await refusal(req('/api/repos'), tailnet), null);
  assert.equal(await refusal(req('/r/x/api/crs/001/shipped', { method: 'POST' }), tailnet), null);
});

test('the Host must be the hub: local names or this machine\'s tailnet name', async () => {
  for (const host of ['127.0.0.1:39700', 'localhost:39700', 'LOCALHOST:39700', 'box.tail1234.ts.net:39700']) {
    assert.equal(await refusal(req('/', { host }), tailnet), null, host);
  }
  // DNS rebinding: the attacker's name resolves to 127.0.0.1.
  for (const host of ['evil.example:39700', 'other.tail1234.ts.net:39700', '127.0.0.1.evil.example']) {
    assert.match(await refusal(req('/', { host }), tailnet), /unknown host/, host);
  }
  // No tailscale, or not logged in: no tailnet name is allowed.
  assert.match(await refusal(req('/', { host: 'box.tail1234.ts.net:39700' }), async () => null), /unknown host/);
});

test('the hub\'s own pages are answered', async () => {
  const page = { origin: 'http://127.0.0.1:39700', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' };
  assert.equal(await refusal(req('/r/x/cr/001/api/comments', page), tailnet), null);
  assert.equal(await refusal(req('/r/x/cr/001/api/review', { method: 'POST', ...page }), tailnet), null);
  const phone = { host: 'box.tail1234.ts.net:39700', origin: 'http://box.tail1234.ts.net:39700', 'sec-fetch-site': 'same-origin' };
  assert.equal(await refusal(req('/api/update', { method: 'POST', ...phone }), tailnet), null);
  // Typed in the address bar, or opened from a bookmark.
  assert.equal(await refusal(req('/', { 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate' }), tailnet), null);
});

test('requests another site\'s page sends are refused', async () => {
  // A form or fetch() POST: the browser names the other site in Origin.
  for (const path of ['/api/update', '/r/x/api/crs/001/shipped', '/r/x/api/crs/001/cancel', '/r/x/cr/001/api/comments']) {
    assert.match(await refusal(req(path, { method: 'POST', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }), tailnet), /another site/, path);
  }
  // Another server on 127.0.0.1 (another port) is a different origin too.
  assert.match(await refusal(req('/api/update', { method: 'POST', origin: 'http://127.0.0.1:5173', 'sec-fetch-site': 'same-site' }), tailnet), /another site/);
  assert.match(await refusal(req('/api/update', { method: 'POST', origin: 'null' }), tailnet), /another site/);
  // A GET with no Origin (an <img> or no-cors fetch) still has Sec-Fetch-Site.
  assert.match(await refusal(req('/r/x/cr/001/api/comments', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' }), tailnet), /another site/);
  // Even as a navigation, an /api/ GET is refused: reading comments marks them read by the agent.
  assert.match(await refusal(req('/r/x/cr/001/api/comments', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }), tailnet), /another site/);
});

test('a link to a CR page from another site still opens it', async () => {
  const link = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' };
  assert.equal(await refusal(req('/r/x/cr/001/', link), tailnet), null);
  assert.equal(await refusal(req('/', link), tailnet), null);
  assert.match(await refusal(req('/r/x/cr/001/', { ...link, method: 'POST', origin: 'https://evil.example' }), tailnet), /another site/);
});

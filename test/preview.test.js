import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { createPreview } from '../lib/preview.js';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const get = (port, path, headers = {}) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
    let body = '';
    res.on('data', (d) => (body += d));
    res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
  }).on('error', reject);
});

test('the preview port forwards to the CR\'s server, websockets included, and refuses other sites', async () => {
  // the agent's server: echoes what it got
  const app = http.createServer((req, res) => res.end(`${req.method} ${req.url} host=${req.headers.host}`));
  let appSocketEnded = false;
  app.on('upgrade', (req, socket) => {
    socket.on('end', () => {
      appSocketEnded = true;
      socket.destroy();
    });
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (d) => socket.write(`echo:${d}`));
  });
  const appPort = await listen(app);
  const preview = createPreview(async () => null);
  const port = await listen(preview.server);
  try {
    assert.equal((await get(port, '/')).status, 404, 'nothing opened yet');

    preview.open(appPort, 'cr/001');
    const res = await get(port, '/assets/a.js?x=1');
    assert.equal(res.status, 200);
    assert.equal(res.body, `GET /assets/a.js?x=1 host=127.0.0.1:${appPort}`);

    // closing another CR's preview leaves this one; closing this one ends it
    preview.close('cr/002');
    assert.equal((await get(port, '/')).status, 200);
    preview.close('cr/001');
    assert.equal((await get(port, '/')).status, 404);
    preview.open(appPort, 'cr/001');

    // another site's page, or a name that isn't this machine (DNS rebinding): refused
    assert.equal((await get(port, '/', { origin: 'https://evil.example' })).status, 403);
    assert.equal((await get(port, '/', { host: 'evil.example' })).status, 403);

    // a websocket goes through both ways
    const echoed = await new Promise((resolve, reject) => {
      const s = net.connect(port, '127.0.0.1', () => s.write(`GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`));
      let got = '';
      s.on('data', (d) => {
        got += d;
        if (got.includes('101') && !got.includes('echo:')) s.write('hi');
        if (got.includes('echo:hi')) { s.destroy(); resolve(got); }
      });
      s.on('error', reject);
    });
    assert.match(echoed, /101 Switching Protocols[\s\S]*echo:hi/);

    // closing the browser's side closes the server's
    for (let i = 0; i < 20 && !appSocketEnded; i++) await new Promise((r) => setTimeout(r, 25));
    assert.ok(appSocketEnded);

    // the server isn't running: a clear error
    app.closeAllConnections();
    await new Promise((r) => app.close(r));
    const down = await get(port, '/');
    assert.equal(down.status, 502);
    assert.match(down.body, /is the CR's server running/);
  } finally {
    preview.server.closeAllConnections();
    preview.server.close();
    app.close();
  }
});

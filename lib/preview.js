/*
 * The preview port: the hub's port + 1, on 127.0.0.1. It shows one CR's app at a time: the server
 * the agent runs on 127.0.0.1 and registered with PUT /api/crs/NNN/preview. The CR page's Preview
 * link (REPO/cr/NNN/preview, lib/hub.js) points it at that CR's port, then opens it here.
 *
 * It's another origin than the hub, so the app works as it would on its own (absolute paths,
 * storage, websockets) and its scripts can't use the hub: lib/origin.js refuses requests to the
 * hub from any other origin. The same check keeps other sites out of the preview.
 */
import http from 'node:http';
import net from 'node:net';
import { refusal } from './origin.js';

const HOST = '127.0.0.1';

/** A web-Request-like view of a Node request, enough for lib/origin.js */
function asRequest(req) {
  return {
    url: `http://${HOST}${req.url}`,
    method: req.method,
    headers: { get: (name) => req.headers[name.toLowerCase()] ?? null },
  };
}

/**
 * The preview server. `target` holds the port it forwards to (null: nothing to show) and `owner`
 * the CR it belongs to. The hub sets both when the owner opens a CR's preview, and clears them when
 * that CR's page closes its preview, so only the CR being looked at is shown.
 */
export function createPreview(tailnet) {
  const state = { target: null, owner: null };

  const refuse = async (req) => {
    if (state.target === null) return 'no preview open: use the Preview link on a CR page';
    return refusal(asRequest(req), tailnet);
  };

  const server = http.createServer(async (req, res) => {
    const reason = await refuse(req).catch(() => 'refused');
    if (reason) {
      res.writeHead(state.target === null ? 404 : 403, { 'content-type': 'text/plain; charset=utf-8' }).end(reason);
      return;
    }
    const upstream = http.request(
      { host: HOST, port: state.target, method: req.method, path: req.url, headers: { ...req.headers, host: `${HOST}:${state.target}` } },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`nothing answers on port ${state.target}: is the CR's server running?`);
    });
    req.pipe(upstream);
  });

  // Websockets (a dev server's live reload): the upgrade request goes through as it came, then
  // bytes flow both ways.
  server.on('upgrade', async (req, socket, head) => {
    if (await refuse(req).catch(() => 'refused')) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const up = net.connect(state.target, HOST, () => {
      const headers = { ...req.headers, host: `${HOST}:${state.target}` };
      const lines = [`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(headers).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x) => `${k}: ${x}`))];
      up.write(lines.join('\r\n') + '\r\n\r\n');
      if (head?.length) up.write(head);
      up.pipe(socket);
      socket.pipe(up);
    });
    const close = () => {
      up.destroy();
      socket.destroy();
    };
    // when either side ends or fails, so does the other
    for (const s of [up, socket]) {
      s.on('error', close);
      s.on('close', close);
    }
  });

  return {
    server,
    /** Show the server on `port`, for the CR `owner`, from now on */
    open(port, owner) {
      state.target = port;
      state.owner = owner;
    },
    /** Stop showing anything, if `owner`'s preview is still the one shown */
    close(owner) {
      if (state.owner !== owner) return;
      state.target = null;
      state.owner = null;
    },
    listen(port) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, HOST, () => {
          server.off('error', reject);
          resolve(server);
        });
      });
    },
  };
}

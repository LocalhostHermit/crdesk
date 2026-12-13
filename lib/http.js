/*
 * Serve a web-style handler (Request -> Response) with Node's http module, on 127.0.0.1 only.
 * Request bodies are read whole, up to MAX_BODY; larger ones get 413.
 * Text responses (pages, scripts, JSON) are compressed with Brotli or gzip when the browser
 * accepts it. Immutable ones (asset files, whose names carry a content hash) are compressed once
 * and kept in memory.
 */
import http from 'node:http';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const HOST = '127.0.0.1';
const MAX_BODY = 1024 * 1024;

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function toRequest(req, body, port) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const url = new URL(req.url, `http://${HOST}:${port}`);
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  return new Request(url, { method: req.method, headers, body: hasBody ? body : undefined });
}

const COMPRESSIBLE = /^(text\/(?!event-stream)|application\/(javascript|json|xml)|image\/svg\+xml)/;
const brotli = (level) => ({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: level } });
const compressWhole = { br: promisify(zlib.brotliCompress), gzip: promisify(zlib.gzip) };
const immutable = new Map(); // `${encoding} ${url}` -> compressed body

/** The encoding to send `response` in for this request: 'br', 'gzip' or null (as is). */
function encodingFor(req, response) {
  if (!response.body || response.headers.has('content-encoding')) return null;
  if (!COMPRESSIBLE.test(response.headers.get('content-type') ?? '')) return null;
  const accept = req.headers['accept-encoding'] ?? '';
  if (/\bbr\b/.test(accept)) return 'br';
  if (/\bgzip\b/.test(accept)) return 'gzip';
  return null;
}

async function send(req, res, response) {
  const headers = {};
  response.headers.forEach((value, name) => { if (name !== 'set-cookie') headers[name] = value; });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) headers['set-cookie'] = cookies;
  const encoding = encodingFor(req, response);
  if (encoding) {
    headers['content-encoding'] = encoding;
    headers.vary = 'accept-encoding';
    delete headers['content-length'];
  }
  if (!response.body || req.method === 'HEAD') {
    res.writeHead(response.status, headers).end();
    return;
  }

  // Asset files never change under the same name: compress them once, at a higher level.
  if (encoding && /\bimmutable\b/.test(headers['cache-control'] ?? '')) {
    const key = `${encoding} ${req.url}`;
    if (!immutable.has(key)) {
      const body = Buffer.from(await response.arrayBuffer());
      immutable.set(key, await compressWhole[encoding](body, encoding === 'br' ? brotli(9) : { level: 9 }));
    }
    res.writeHead(response.status, headers).end(immutable.get(key));
    return;
  }

  res.writeHead(response.status, headers);
  const out = encoding === 'br' ? zlib.createBrotliCompress(brotli(5))
    : encoding === 'gzip' ? zlib.createGzip({ level: 6 }) : null;
  if (out) out.pipe(res);
  const sink = out ?? res;
  const reader = response.body.getReader();
  res.on('close', () => reader.cancel().catch(() => {}));
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    sink.write(value);
  }
  sink.end();
}

/** Start serving. Resolves with the http.Server once listening; rejects if the port is taken. */
export function listen(handler, { port }) {
  const server = http.createServer(async (req, res) => {
    try {
      const body = await readBody(req);
      if (body === null) {
        res.writeHead(413, { 'content-type': 'text/plain' }).end('request body too large');
        return;
      }
      await send(req, res, await handler(toRequest(req, body, server.address().port)));
    } catch (err) {
      console.error(err);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('internal error');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}

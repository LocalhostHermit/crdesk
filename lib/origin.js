/*
 * Which requests the hub answers, so that a web page on another site can't use it.
 *
 * - The Host header must name the hub: 127.0.0.1, localhost, or this machine's tailnet name (what
 *   `tailscale serve` passes on). Any other name means the page reached 127.0.0.1 through its own
 *   domain (DNS rebinding), so the request is refused.
 * - A browser sends Origin and Sec-Fetch-Site. A request whose Origin isn't the hub's own, or whose
 *   Sec-Fetch-Site is neither same-origin nor none, came from another site and is refused, except
 *   a plain link to a page (a GET navigation outside /api/).
 * - Requests without those headers (curl, agents, the CLI) are let in.
 */
import { execFile } from 'node:child_process';

const LOCAL = new Set(['127.0.0.1', 'localhost']);
const RETRY_MS = 60_000;

/** This machine's tailnet name (no trailing dot), or null. Looked up once, again a minute after a failure. */
export function tailnetName() {
  let cached = null;
  let failedAt = 0;
  return () => {
    if (cached) return cached;
    if (Date.now() - failedAt < RETRY_MS) return Promise.resolve(null);
    cached = new Promise((resolve) => {
      execFile('tailscale', ['status', '--self', '--json'], { timeout: 5000 }, (err, stdout) => {
        let name = null;
        try { if (!err) name = JSON.parse(stdout).Self.DNSName.replace(/\.$/, '').toLowerCase() || null; } catch {}
        if (!name) { cached = null; failedAt = Date.now(); }
        resolve(name);
      });
    });
    return cached;
  };
}

/** The request's host name, lowercased, without the port. */
function hostName(host) {
  return host.replace(/:\d+$/, '').toLowerCase();
}

/**
 * Null when the hub should answer `request`, else the reason to refuse it. `ownTailnetName` is a
 * function that resolves to the tailnet name or null.
 */
export async function refusal(request, ownTailnetName) {
  const url = new URL(request.url);
  const host = request.headers.get('host') ?? url.host;
  const name = hostName(host);
  if (!LOCAL.has(name)) {
    const tailnet = name.endsWith('.ts.net') ? await ownTailnetName() : null;
    if (!tailnet || name !== tailnet) return `unknown host: ${host}`;
  }

  const origin = request.headers.get('origin');
  if (origin !== null && origin.toLowerCase() !== `http://${host.toLowerCase()}`) {
    return `request from another site refused: ${origin}`;
  }

  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin' && site !== 'none') {
    const link = ['GET', 'HEAD'].includes(request.method)
      && request.headers.get('sec-fetch-mode') === 'navigate'
      && !url.pathname.includes('/api/');
    if (!link) return 'request from another site refused';
  }
  return null;
}

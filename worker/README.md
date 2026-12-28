# Install check-in

A Cloudflare Worker at `https://crdesk.dev/api/ping` that counts active crdesk installs. A running
hub sends one check-in a day (`lib/telemetry.js`):

```json
{ "id": "<the id this Worker gave it>", "version": "0.5.3", "os": "linux", "arch": "x64" }
```

The first check-in has no `id`. The Worker makes a random one, signs it with `ID_KEY` and answers
`{"id": "<uuid>.<signature>"}`; the install saves it and sends it from then on. An id the Worker
didn't sign gets 403, so made-up ids are never counted, and each new id costs a request that the
rate-limit rule below caps. A check-in must also carry `User-Agent: crdesk/<version>`, matching
the version in its body, or it gets 400. Anyone can copy that header; it only turns away scanners
and requests not written for crdesk.

Only released versions are counted, from 0.5.3 (the first with the check-in) on. The Worker keeps
the versions it knows in the `versions` table. When a check-in names one it doesn't know, it asks
GitHub whether `github.com/LocalhostHermit/crdesk/releases/tag/v<version>` exists: if so the
version is added and the check-in counted, if not (or GitHub doesn't answer) the check-in gets 400.
A version GitHub denied isn't asked about again for a minute, so made-up versions can't make the
Worker call GitHub on every request. A new release is counted from its first check-in.

The Worker keeps one row per id in a D1 database: version, OS, architecture, and the first and last
day (UTC) it checked in. It stores no IP address and keeps no request logs. Rows are kept for good.
Anything that isn't a well-formed check-in gets 400 and stores nothing.

## Deploying

Only with the owner's OK. From this folder, logged in with `npx wrangler login`:

1. Create the database, and put the `database_id` it prints into `wrangler.jsonc`:
   `npx wrangler d1 create crdesk-installs`
2. Create the table: `npx wrangler d1 execute crdesk-installs --remote --file schema.sql`
3. Set the signing key, a random value that never goes in the repo:
   `openssl rand -base64 32 | npx wrangler secret put ID_KEY`
   Changing it later makes every install's id invalid; they'd get 403 until they're given new ones.
4. Deploy: `npx wrangler deploy`
5. In the Cloudflare dashboard, under crdesk.dev → Security → WAF → Rate limiting rules, add one
   rule: URI path equals `/api/ping`, 5 requests per 10 seconds per IP, action Block. It runs before
   the Worker, so the Worker still never sees IP addresses.

The route needs crdesk.dev on Cloudflare (it is: the site is proxied through it).

## Counting

```bash
npx wrangler d1 execute crdesk-installs --remote --command "<query>"
```

An install that checked in on at least two different days is a returning install. Count those:
a real install comes back every day the hub runs, while someone inflating the numbers would have
to keep each fake id checking in day after day. Installs seen on one day only are new ones, ones
tried once, and most fakes, so they're shown separately.

- Returning installs active in the last 30 days: `SELECT count(*) FROM installs WHERE last_seen > first_seen AND last_seen >= date('now', '-30 days')`
- Same, last 7 days: `SELECT count(*) FROM installs WHERE last_seen > first_seen AND last_seen >= date('now', '-7 days')`
- Seen on one day only, last 30 days: `SELECT count(*) FROM installs WHERE last_seen = first_seen AND last_seen >= date('now', '-30 days')`
- Returning installs by version, last 30 days: `SELECT version, count(*) FROM installs WHERE last_seen > first_seen AND last_seen >= date('now', '-30 days') GROUP BY version ORDER BY 2 DESC`
- By OS and architecture: `SELECT os, arch, count(*) FROM installs WHERE last_seen > first_seen AND last_seen >= date('now', '-30 days') GROUP BY 1, 2`
- New installs per day: `SELECT first_seen, count(*) FROM installs GROUP BY 1 ORDER BY 1 DESC LIMIT 30`

These are approximate: anyone can still ask for ids, slowly, from many addresses.

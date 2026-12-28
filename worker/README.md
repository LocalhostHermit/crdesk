# Active installs

A Cloudflare Worker at `https://crdesk.dev/api/ping` that counts active crdesk installs. A running
hub sends one ping a day (`lib/telemetry.js`):

```json
{ "id": "<the id this Worker gave it>", "version": "0.5.3", "os": "linux", "arch": "x64" }
```

The first ping has no `id`. The Worker makes a random one, signs it with `ID_KEY` and answers
`{"id": "<uuid>.<signature>"}`; the install saves it and sends it from then on. An id the Worker
didn't sign gets 403, so made-up ids are never counted, and each new id costs a request that the
rate-limit rule below caps. A ping must also carry `User-Agent: crdesk/<version>`, matching
the version in its body, or it gets 400. Anyone can copy that header; it only turns away scanners
and requests not written for crdesk.

Only released versions are counted, from 0.5.3 (the first that sends the ping) on. The Worker keeps
the versions it knows in the `versions` table. When a ping names one it doesn't know, it asks
GitHub whether `github.com/LocalhostHermit/crdesk/releases/tag/v<version>` exists: if so the
version is added and the ping counted, if not (or GitHub doesn't answer) the ping gets 400.
A version GitHub denied isn't asked about again for a minute, so made-up versions can't make the
Worker call GitHub on every request. A new release is counted from its first ping.

The Worker keeps one row per id in a D1 database: version, OS, architecture, and the first and last
day (UTC) it pinged. It stores no IP address and keeps no request logs. Rows are kept for good.
Anything that isn't a well-formed ping gets 400 and stores nothing.

## Deploying

Only with the owner's OK. From this folder, logged in with `npx wrangler login`.

It's deployed: the database, the signing key and the route exist, and `wrangler.jsonc` names
the database. The rate-limit rule (step 5) is set in the dashboard, not by wrangler. To deploy a
change to the Worker, run `npx wrangler deploy`; it keeps the signing key.

To set it up from nothing, on another account:

1. Create the database, and put the `database_id` it prints into `wrangler.jsonc`:
   `npx wrangler d1 create crdesk-installs`
2. Create the tables: `npx wrangler d1 execute crdesk-installs --remote --file schema.sql`
3. Deploy: `npx wrangler deploy`. It answers 503 until step 4.
4. Set the signing key, a random value that never goes in the repo:
   `openssl rand -base64 32 | npx wrangler secret put ID_KEY`
   Changing it later makes every install's id invalid; they'd get 403 until they're given new ones.
5. In the Cloudflare dashboard, under crdesk.dev → Security → WAF → Rate limiting rules, add one
   rule: URI path equals `/api/ping`, 5 requests per 10 seconds per IP, action Block for 10
   seconds. It runs before the Worker, so the Worker still never sees IP addresses.

`workers_dev` and `preview_urls` are off in `wrangler.jsonc`, so the Worker has no address other
than the route, and nothing reaches it without passing the rate-limit rule.

The route needs crdesk.dev on Cloudflare (it is: the site is proxied through it).

## Counting

```bash
npx wrangler d1 execute crdesk-installs --remote --command "<query>"
```

An install that pinged on at least two different days is a returning install. Count those:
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

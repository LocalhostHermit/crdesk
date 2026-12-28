# Active installs

A Cloudflare Worker at `https://crdesk.dev/api/ping` that counts active crdesk installs. A running
hub sends it one ping a day (`lib/telemetry.js`):

```json
{ "id": "<the id this Worker gave it>", "version": "0.5.3", "os": "linux", "arch": "x64" }
```

The first ping has no `id`; the Worker answers with a random one, which the install sends from then
on. The Worker keeps one row per id in a D1 database: the version, OS and architecture, and the
first and last day (UTC) it pinged. It stores no IP address and keeps no request logs.

`src/index.js` is the Worker, `schema.sql` its tables, and `wrangler.jsonc` its config. It's
deployed by hand, on the owner's OK. [crdesk.dev/privacy](https://crdesk.dev/privacy) describes the
ping for users, and how to turn it off.

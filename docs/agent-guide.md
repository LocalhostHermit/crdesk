# Local review: guide for coding agents

For any coding agent (Claude Code, Codex, Cursor, Gemini CLI, Aider, ...): everything here is a
shell command or an HTTP call.

The owner reviews changes locally, one change request (CR) at a time. A CR is a pair of
commits (base, head) that the hub saves with a description. The owner comments in the browser;
you reply and fix. Rules that always hold:

- **Never** open GitHub pull requests, not even drafts.
- **Never** mark a comment resolved. Only the owner resolves.
- **Never** push to `main` unless the owner says "push", and only CRs they approved.
- Servers listen on `127.0.0.1` only. Remote access is `tailscale serve --http` (tailnet only),
  never `tailscale funnel`, never `0.0.0.0`.

## Where the hub is

`HUB` below is the folder of the hub's repo: the folder that contains this guide's `docs/`
folder.

```bash
HUB=<path to the hub's repo>
```

The first time only, build it: `npm --prefix "$HUB" run build:diffx`.

## 1. Start the hub for the repo under review

One hub per repo. Start it as a long-running background process (it keeps running until stopped):

```bash
node "$HUB/bin/serve.js" --repo <repo> --port 39700
```

It prints `<name> for <repo> at http://127.0.0.1:39700/`. If the port is taken it exits with
an error; it never picks another port. If a hub for this repo is already running, reuse it.

The hub keeps its data (CRs, patches, comments) in `.review-hub/` inside the repo. Make git
ignore it locally, so it is never committed (this writes to `.git/`, not to `.gitignore`):

```bash
EXCLUDE=$(git -C <repo> rev-parse --git-path info/exclude)
grep -qxF '.review-hub/' "$EXCLUDE" 2>/dev/null || echo '.review-hub/' >> "$EXCLUDE"
```

For the owner's other devices, expose it to the tailnet:

```bash
tailscale serve --bg --http=39700 http://127.0.0.1:39700
```

## 2. Create a CR

Commit the change on a branch first. `base` is what it builds on (`main`, or the previous CR's
branch when CRs are stacked); `head` is the branch or commit with the change.

```bash
curl -s -X POST http://127.0.0.1:39700/api/crs -H 'content-type: application/json' \
  -d @- <<'EOF'
{"id": "012", "title": "Short title", "description": "<markdown>", "base": "main", "head": "cr-012-slug"}
EOF
```

Add `"id": "012"` to give the CR the same number as its branch (`cr-012-...`); without it the
hub takes the next free number. A taken id is refused (409).

Build the JSON with a tool that escapes it (e.g. `python3 -c 'import json; ...'`) when the
description has quotes or newlines. The response has the CR's `id` (`001`, `002`, ...).
Errors come back as `{"error": "..."}`: base and head must be commits, base must be an ancestor
of head, and the diff must not be empty.

The description is what the owner reads first. Include: summary, files changed, behaviour,
testing done, what is **not** verified, and **Outside the diff** (anything you changed that the
diff can't show: git config, files in ignored folders, installed tools).

Then give the owner the link: `http://<tailnet hostname>:39700/cr/<id>/` (find the hostname with
`tailscale status --self --json`, field `DNSName`, without the trailing dot).
Then wait for the owner (step 4).

## 3. Read the owner's comments

```bash
curl -s http://127.0.0.1:39700/cr/<id>/api/comments
```

Each comment has `id`, `filePath`, `side` (`additions` | `deletions`), `lineNumber`,
`lineContent`, `body`, `status`, `replies`. Each reply has `body`, `createdAt` and `author`
(`user` or `agent`; a reply without `author` is the agent's). Comments are saved on disk by the
hub; they survive restarts.

A comment is a thread: the owner can reply to your replies. Handle a comment when its `status`
is `open` **and the owner wrote last**: it has no replies, or its last reply's `author` is `user`.
Read the whole thread before answering.

- **Change request:** make the change, then reply with what you did (and the commit).
- **Question:** answer in a reply. Don't change code.
- **Unclear:** reply asking. Don't guess.

```bash
curl -s -X POST http://127.0.0.1:39700/cr/<id>/api/comments/<comment id>/replies \
  -H 'content-type: application/json' -d '{"author": "agent", "body": "Done in abc1234: renamed x to parsedToken."}'
```

Never change a comment's `status` (no `PUT` with `status`): the owner resolves and reopens
threads with the page's buttons.

## 4. Wait for the owner

After handing over a CR (or a revision), wait for the owner to act instead of asking them to
tell you:

```bash
node "$HUB/bin/wait.js" --after <cursor>
```

It waits until the owner does something on the hub (comments, replies, resolves or reopens a
thread, approves or requests changes), prints one line per event and a last line `cursor N`,
then exits. Always pass the cursor from the previous run as `--after`, so nothing that happened
in between is missed. The first time, run it without `--after`: it starts from now.

| Exit | Meaning |
|---|---|
| 0 | events printed; act on them, then wait again with the new cursor |
| 2 | `--timeout` reached, nothing happened (`nothing yet`); wait again with the printed cursor |
| 1 | error (e.g. the hub isn't running) |

How to run it depends on what your agent can do:
- **Can run a command in the background and be told when it exits** (e.g. Claude Code's
  `run_in_background`): run it in the background without `--timeout`, and carry on or end your
  turn. When it exits, act on what it printed.
- **Can only run commands in the foreground:** run it with `--timeout 600` (or whatever your
  tool's limit allows) and run it again on exit 2.

Other options: `--cr NNN` (one CR only), `--json` (`{ cursor, events }`), `--all` (include your
own events), `--hub URL` (default `http://127.0.0.1:39700`).

What to do with each event:

| Event line | Do |
|---|---|
| `owner commented ...`, `owner replied ...` | step 3: handle that thread |
| `owner requested changes` | step 3: read the CR's open threads, fix, then step 5 |
| `owner approved` | nothing to do; push only when the owner says "push" |
| `owner reopened ...` | the thread is open again: read it (step 3) |
| `owner resolved ...`, `owner cleared the decision` | nothing to do |

The same events are available over HTTP: `GET /api/events?after=N&wait=S` (S up to 60 seconds;
optional `cr=NNN`, `by=user|agent`) returns `{ cursor, events }`.

## 5. Add a revision after fixing

Commit the fixes on the same branch, then:

```bash
curl -s -X POST http://127.0.0.1:39700/api/crs/<id>/revisions -H 'content-type: application/json' \
  -d '{"head": "cr-branch", "note": "Round 1: renamed x, answered 2 questions"}'
```

The owner sees each note in the description's revisions table and can view "changes since
revision N", so say what changed in this revision.
Then wait for the owner again (step 4).

Pass `"base"` too if the base moved (an earlier CR in the stack changed). Optional
`"description"` replaces the description. The page shows the new revision on reload; comments stay.

## 6. Approval and push

The home page (`http://<tailnet hostname>:39700/`) lists every CR with its state; the owner
approves or requests changes on each CR's page. Each CR has a `review` state, pinned to a revision:

| `review` | Meaning |
|---|---|
| `pending` | not decided yet |
| `approved` | approved at the latest revision |
| `stale` | approved an older revision; the latest needs approval again |
| `changes` | the owner requested changes on the latest revision; adding a revision makes it `pending` again |

Never make or change a decision yourself (`POST /cr/<id>/api/review` is the owner's).
Push only when the owner says "push", only CRs whose `review` is `approved`, in stack order.
Before pushing, check no commit carries a personal email:

```bash
git log <range> --format='%ae %ce' | grep -v users.noreply.github.com   # must print nothing
```

## Other API calls

| Call | Returns |
|---|---|
| `GET /api/crs` | all CRs, each with its `review` state |
| `GET /api/crs/<id>` | one CR: title, status, revisions (base, head, note, file and line counts) |
| `GET /api/crs/<id>/description` | the description |
| `GET /api/crs/<id>/revisions/<n>/patch` | the saved diff of revision n |
| `GET /api/events?after=<cursor>` | what happened since the cursor (see step 4) |

## Stopping

Stop the hub process (and any running `wait.js`), then `tailscale serve --http=39700 off`.

## For the owner: a command on every event

When no agent session is open, the hub itself can run a command for each event the owner causes:
`node "$HUB/bin/serve.js" --repo <repo> --on-event "<command>"`. The command gets the event as
JSON on stdin, one at a time (e.g. to start an agent headless, or send a phone notification).
The agent's own events never run it.

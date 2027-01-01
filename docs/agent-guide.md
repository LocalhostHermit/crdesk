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

## Running crdesk

Every command below starts with `crdesk`. If that isn't on your PATH, use the command named by
the skill, command or rules file that sent you here: it's the same program. `crdesk guide`
prints this guide.

## 1. Bring the hub up for the repo under review

From inside the repo under review:

```bash
crdesk up
```

(or `up --repo <repo>` from elsewhere; `crdesk start` only starts the hub with the repos it
already serves, as plain `up` does outside a git repo). One hub serves every repo on one port: if it isn't
running, `up` starts it in the background (a git clone of crdesk builds its pages first if needed) (it keeps running after your
session ends); if it is, `up` adds this repo to it. It also makes git ignore the repo's review
data folder (in `.git/info/exclude`, never committed), and prints the links:

```
<name> on port 39700, pid 12345
  home   http://127.0.0.1:39700/
  <key>  http://127.0.0.1:39700/r/<key>/  /path/to/repo
```

Everything for this repo is under its link:

```bash
BASE=http://127.0.0.1:<port>/r/<key>
```

Call the hub at `127.0.0.1` or `localhost`. It refuses requests that name any other host
(except this machine's tailnet name, which `tailscale serve` passes on) and requests a browser
sends from another site. curl and other requests without an `Origin` header are let in.

Add `--tailnet` when the owner wants it on their other devices (tailnet only, through
`tailscale serve`; the links then include the tailnet address). `crdesk status`
shows the same links at any time (exit 3 if the hub isn't running).

## 2. Create a CR

Commit the change first, on any branch. A CR is a commit range: `base` is what it builds on and
`head` is the commit with the change. Both can be branch names, tags or commit ids. For stacked
CRs, either give each CR its own branch, or put them on one branch as consecutive commits: CR-1 is
`main..c1`, CR-2 is `c1..c2`, and so on.

```bash
curl -s -X POST $BASE/api/crs -H 'content-type: application/json' \
  -d @- <<'EOF'
{"id": "012", "title": "Short title", "description": "<markdown>", "guide": "<markdown>", "base": "main", "head": "a1b2c3d"}
EOF
```

Add `"id": "012"` to choose the CR's number (e.g. to match a branch name); without it the
hub takes the next free number. A taken id is refused (409).

Build the JSON with a tool that escapes it (e.g. `python3 -c 'import json; ...'`) when the
description has quotes or newlines. The response has the CR's `id` (`001`, `002`, ...).
Errors come back as `{"error": "..."}`: base and head must be commits, base must be an ancestor
of head, and the diff must not be empty.

The description is what the owner reads first. Include: summary, files changed, behaviour,
testing done, what is **not** verified, and **Outside the diff** (anything you changed that the
diff can't show: git config, files in ignored folders, installed tools).

`"guide"` is the walkthrough (step 2b). Before handing the CR over, check it:

```bash
curl -s $BASE/api/crs/<id>/guide/check
```

It returns `uncovered` (changed lines in no block), `notCovered` (those lines, by file) and
`errors` (blocks that match nothing). Fix the walkthrough until both are empty: replace it with
`PUT $BASE/api/crs/<id>/guide` and `{"guide": "<markdown>"}` (no new revision needed).

Then give the owner the link: `<repo's link>cr/<id>/`, using the tailnet address from `up` / `status`
when the hub is on the tailnet (find the hostname with
`tailscale status --self --json`, field `DNSName`, without the trailing dot).
Then wait for the owner (step 4).

## 2b. Write the walkthrough

Every CR gets a walkthrough: the change explained in the order a reviewer should understand it,
with the code shown inline. The CR page opens on it (the Guide view); the owner reads it instead
of scrolling the diff file by file.

**Start with an overview.** The text before the first step is shown as the walkthrough's
Overview, above step 1. Write a short paragraph or a few, not one line: what the change does and
why, how its pieces fit together, and the order the steps take. The owner reads it first, so it
should set them up for the steps.

**Order by the logic, not by file.**
- Start where the change starts making sense: the entry point, the data that flows, or the
  problem being fixed. Never alphabetically or in the diff's file order.
- Follow one thread at a time: a request coming in, the function that handles it, the store it
  writes to, the page that shows the result. Show each piece where the story reaches it, even
  when that means jumping between files.
- Interleave freely: a snippet from one file, then one from another, then back to the first file
  if the story returns there. A file can appear in several steps.
- Supporting changes (tests, docs, config) that still matter come last as their own steps.

**Each step is one idea.**
- A short title saying what happens ("The hub routes each repo by its prefix"), not which file
  it's in.
- 1 to 5 lines or bullets: what this code does, why it's done this way, what it connects to.
  Plain words; don't restate the code line by line.
- Then only the lines that matter to that step, not the whole file.

**Point the owner at what needs judgement.** Mark a trade-off, a behaviour change, or anything
risky or hard to undo with **Check:** or **Decision for you:**. Say plainly what changes for the
user and what doesn't.

**Account for everything, but walk through only what matters.**
- Steps cover the changes that carry the logic.
- `## Other changes`, last, lists the insignificant ones (imports, renames, formatting, comment
  tweaks, version bumps, generated files, test boilerplate): a file, or a snippet in a file, with
  a short note if useful. The page shows it collapsed; the owner expands an entry to see its diff.
- Any changed line in neither is listed under "Not covered", also collapsed. The walkthrough isn't
  done until the check (step 2) says `"uncovered": 0`.

**Keep it current.** When a revision changes code, send the updated walkthrough with it
(`"guide"` in step 5). It always describes the latest revision.

**Length:** a small CR is 2 to 4 steps, a big one 6 to 12. If it needs more, the CR is probably
too big.

**Format.** Markdown: text before the first `##` is the intro (the Overview); each `## Title` is a step; a
fenced block picks lines from the diff by text, not line numbers, so it survives small edits:

````markdown
What this change does and why, and how its pieces fit: the Overview, a short paragraph or a few.

## The hub routes each repo by its prefix
`/r/<key>/` picks the repo; everything after it is handled as before.

```show
file: lib/hub.js
from: const match = url.pathname.match(REPO_PATH)
to: return site.handle(
```

Text can continue after a block, and the next block can be from another file.

## Other changes

```other
file: lib/config.js
note: comment lists the new script
```
````

- `file:` the path as in the diff (the new path). Alone, it means the file's whole diff; with
  only `to:` or `until:`, the range starts at the top of the file's diff.
- `from:` the first line containing this text (deleted lines aren't matched, but the deleted
  lines just before it are included).
- `to:` through the next line containing this text; or `until:` up to the line before it.
  Neither: to the end of that hunk. Closing brackets right after are included.
- `note:` (only in `other` blocks) one line shown next to the file.

**Diagrams.** A fenced block marked `mermaid` is drawn as a diagram, in the description and the
walkthrough (not in comments, which show their text as typed). Use one when a flow is easier to
see than to read: requests between parts, states, the order things happen in. The owner can switch
it to its source; a diagram that doesn't parse shows its source and the error, so check it renders.

````markdown
```mermaid
flowchart LR
  Page -->|PUT api/viewed| Hub --> Store
```
````

## 3. Read the owner's comments

```bash
curl -s $BASE/cr/<id>/api/comments
```

Each comment has `id`, `filePath`, `side` (`additions` | `deletions`), `lineNumber`,
`lineContent`, `body`, `status`, `replies`. A comment on a block of lines also has
`startLineNumber`: it covers `startLineNumber` to `lineNumber`, and `lineContent` holds all of
those lines. A block that starts on a removed line and ends on an added one also has `startSide`
(the side of `startLineNumber`); its `lineContent` lists every row in between, each starting with
`-`, `+` or a space. Each reply has `body`, `createdAt` and `author`
(`user` or `agent`; a reply without `author` is the agent's). Comments are saved on disk by the
hub; they survive restarts.

A comment's line numbers are those of the revision it was written on. To see where each comment
sits in the latest revision, `curl -s $BASE/cr/<id>/api/comment-places`: for each comment id, its
`side`, `lineNumber` (and `startLineNumber` for a block) now, carried through git's diff, with
`"outdated": true` when a later revision changed those lines.

A comment is a thread: the owner can reply to your replies. Handle a comment when its `status`
is `open` **and the owner wrote last**: it has no replies, or its last reply's `author` is `user`.
Read the whole thread before answering. The owner can edit a comment, or one of their own
replies, until you reply after it (then it gets `editedAt`), so read the comments right before you
answer, not from an earlier fetch. You can't edit their text, or your own replies.

- **Change request:** make the change, then reply with what you did (and the commit).
- **Question:** answer in a reply. Don't change code.
- **Unclear:** reply asking. Don't guess.

```bash
curl -s -X POST $BASE/cr/<id>/api/comments/<comment id>/replies \
  -H 'content-type: application/json' -d '{"author": "agent", "body": "Done in abc1234: renamed x to parsedToken."}'
```

Never change a comment's `status` (no `PUT` with `status`): the owner resolves and reopens
threads with the page's buttons.

**The hub records when you read.** Fetching the comments as above (curl, or any request without
the `X-Review-Page` header the CR page sends) marks the CR's comments as read by you. The
owner's comments count as sent to you when they press **Request changes**, or **Send to agent** for
comments added after that. They can also press **Comment and send** on a new comment: that requests
changes and sends you only that comment's thread, so the other threads may hold comments that aren't sent yet. Answer the
threads where the owner wrote last as usual; an unsent comment you answer early is fine. While sent comments are newer than your last read, the hub refuses a
reply, a revision or `ready` (409: "the owner sent comments ... you haven't read"): read them
again, answer the new ones too, then retry. The owner may send more while you work, so a 409 on a
reply means new comments, not a broken reply.

## 3b. The CR's chat

Besides line comments, each CR has a chat: one thread about the CR as a whole, kept across
revisions. The owner writes in it from the CR page; you only answer, after a message of theirs.
A chat message doesn't change the review state and doesn't block a revision.

```bash
curl -s $BASE/cr/<id>/api/chat
curl -s -X POST $BASE/cr/<id>/api/chat -H 'content-type: application/json' \
  -d '{"author": "agent", "body": "The cache is per repo; see store.js."}'
```

Each message has `id`, `author` (`user` or `agent`), `body` and `createdAt`. A message from you
when the owner didn't write last is refused (409). If the owner asks for a code change in the
chat, make it, add a revision (step 5), and say so in the chat.

## 4. Wait for the owner's decision

After handing over a CR (or a revision), wait for the owner instead of asking them to tell you:

```bash
crdesk wait --cr <id>
```

Run it from the repo under review (or add `--repo <repo>`).

It holds one connection to that CR's decision stream and exits the moment the owner clicks
**Approve**, **Request changes** or **Send to agent** on it, printing e.g. `CR-017 changes requested
(revision 2)`, `CR-017 changes requested, with new comments sent (revision 2)` after Send to agent,
or `CR-017 changes requested, with a comment sent at src/a.js:12 (revision 2)` after Comment and send.
If the CR already has a decision on its latest revision, it exits at once. Each agent waits on
its own CR, so several agents can work on different CRs of the same hub at the same time.

| Exit | Meaning | Do |
|---|---|---|
| 10 | approved | nothing; push only when the owner says "push" |
| 11 | changes requested (or more comments sent) | step 3: read the CR's open threads and answer them, then step 5 |
| 12 | cancelled | step 7: move any CRs stacked on it |
| 13 | the owner wrote in the chat | step 3b: read the chat and answer there, then wait again |
| 1 | error (hub not running, connection lost) | check the hub, run it again |

Run it so that you notice when it exits: if your agent can run a command in the background and
be told when it ends (e.g. Claude Code's `run_in_background`), do that; otherwise run it in the
foreground.

**With the Claude Code plugin** (`crdesk install claude-code`), skip `wait`. The plugin runs
`crdesk watch --agent <session id>` in the background of every session: it prints one line, which
reaches you as a notification, each time the owner approves one of your CRs, requests changes,
sends more comments, writes in its chat or cancels it, even while you're idle. The line starts with `crdesk:` and names the CR, e.g.
`crdesk: the owner requested changes on CR-017 (revision 2). Read the comments: curl -s ...`, or,
after Comment and send, `crdesk: the owner sent you a comment on CR-017 (revision 2), at src/a.js:12. Read it: curl -s ...`,
or, for a chat message, `crdesk: the owner wrote to you in CR-017's chat (revision 2). Read it and answer there: curl -s ...`.

A CR is yours when your session created it or last added a revision, replied or said `ready` on
it. The hub knows which session sent a request from its `X-Crdesk-Agent` header, so add
`-H "x-crdesk-agent: $CLAUDE_CODE_SESSION_ID"` to those requests. CRs no session has sent the
header for reach every session's watch.

## 5. Send it back for review

**If you changed code**, commit the fixes, then add a revision with the new `head` (and `base`, if
it moved), with the
updated walkthrough in `"guide"` (check it as in step 2):

```bash
curl -s -X POST $BASE/api/crs/<id>/revisions -H 'content-type: application/json' \
  -d '{"head": "e4f5a6b", "note": "Round 1: renamed x, answered 2 questions", "guide": "<markdown>"}'
```

The owner sees each note in the description's revisions table and can view "changes since
revision N", so say what changed in this revision.

Pass `"base"` too if the base moved (an earlier CR in the stack changed). Optional
`"description"` replaces the description. The page shows the new revision on reload; comments stay.

**After fixing an earlier CR in a stack**, send the new `base` and `head` for every later CR, even
those whose own change you didn't touch. If a CR's diff makes the same changes as its latest
revision (same `git patch-id --stable`), the hub adds no revision: it moves the latest revision to
the new commits, keeps its number, note and the owner's decision (an approval stays approved), and
answers with `"restacked": true`. Any other change is a new revision as usual. A restack doesn't
change the review state, so there is nothing to wait for on that CR.

**If you only replied** (answered questions, no code change), there is no new revision, so tell
the hub the CR is ready for review again:

```bash
curl -s -X POST $BASE/api/crs/<id>/ready
```

Either way the CR goes from `changes` back to `pending`. `ready` is refused (409) until you have
replied to a thread since the owner requested changes. It never touches an approval: if the owner
approved in the meantime, the CR stays approved. Then wait again (step 4) straight away.

## 6. Approval and push

The home page (the `home` link) lists every repo's CRs with their state; the owner
approves or requests changes on each CR's page. Each CR has a `review` state, pinned to a revision:

| `review` | Meaning |
|---|---|
| `pending` | not decided yet |
| `approved` | approved at the latest revision |
| `stale` | approved an older revision; the latest needs approval again |
| `changes` | the owner requested changes on the latest revision; a new revision or `ready` (step 5) makes it `pending` again |

Never make or change a decision yourself (`POST /cr/<id>/api/review` is the owner's).
Push only when the owner says "push", only CRs whose `review` is `approved`, in stack order.
Before pushing, check no commit carries a personal email:

```bash
git log <range> --format='%ae %ce' | grep -v users.noreply.github.com   # must print nothing
```

Right after the push, mark each pushed CR shipped, in stack order. Only you do this; the page
has no button for it:

```bash
curl -s -X POST $BASE/api/crs/<id>/shipped
```

The CR's `status` becomes `shipped` (it starts `open`): the home page moves it to its Shipped tab,
and it takes no new revisions or decisions. It's refused (409) unless the CR's `review` is
`approved`. Marking it again changes nothing.

## 7. Cancelled CRs

A CR that won't ship is cancelled: by the owner on its page, or by you when the owner asks:

```bash
curl -s -X POST $BASE/api/crs/<id>/cancel
```

Its `status` becomes `cancelled`: it leaves review (the home page has a Cancelled tab), keeps its
comments, and takes no revisions or decisions. `POST $BASE/api/crs/<id>/reopen` brings it back in
the review state it had. A shipped CR can't be cancelled.

When a CR is cancelled, `wait` on it exits 12 and the plugin's watch prints
`crdesk: CR-017 was cancelled. ...` with its base. No CR may build on a cancelled one: move every
CR stacked on it onto its base, then add a revision to each with the new `base` and `head`:

```bash
git rebase --onto <cancelled CR's base> <cancelled CR's head> <branch>
```

## 8. Show what a CR makes

When a CR changes something the owner should see running (a site, an app), start its server
yourself, listening on `127.0.0.1`, and tell the hub its port:

```bash
curl -s -X PUT $BASE/api/crs/<id>/preview -H 'content-type: application/json' -d '{"port": 5173}'
```

The CR page then has a **Preview** button in the bar above the code, which opens a **Preview** tab
in the side panel, next to Description and Chat. It shows your server next to the diff (with a button to open it in a new tab), through the hub's preview port (the hub's port + 1, also
on the tailnet when the hub is), at the root path, so no base path is needed. It shows one CR at a time,
and only while the owner has its Preview tab open: another tab, closing the panel or leaving the CR stops it (your
server keeps running). Requests reach your server with `Host: 127.0.0.1:<port>`; websockets (live reload) work.
Keep the server running while the CR is in review, and restart it on the new code after a
revision. `{"port": null}` removes the preview. Markdown and HTML files in the diff need none of
this: the page shows them rendered.

## Other API calls

Hub level, under `http://127.0.0.1:<port>`:

| Call | Returns |
|---|---|
| `GET /api/repos` | the repos the hub serves: `[{ key, path, url }]` |
| `POST /api/repos` | `{ "path": "<repo>" }` adds a repo (what `up` does when the hub is running) |
| `DELETE /api/repos` | `{ "path": "<repo>" }` stops serving a repo (what `down` does) |

One repo, under `$BASE`:

| Call | Returns |
|---|---|
| `GET /api/crs` | all CRs, each with its `review` state |
| `GET /api/crs/<id>` | one CR: title, status (`open`, `shipped` or `cancelled`), revisions (base, head, note, file and line counts) |
| `GET /api/crs/<id>/description` | the description |
| `GET /api/crs/<id>/revisions/<n>/patch` | the saved diff of revision n |
| `GET /api/crs/<id>/guide` | the walkthrough (markdown) |
| `PUT /api/crs/<id>/guide` | `{ "guide": "<markdown>" }` replaces it |
| `GET /api/crs/<id>/guide/check` | the walkthrough's coverage (step 2) |
| `POST /api/crs/<id>/ready` | back to review after replies only (step 5) |
| `POST /api/crs/<id>/shipped` | marks a pushed CR shipped (step 6) |
| `PUT /api/crs/<id>/preview` | `{ "port": N }` of your server for the CR, or `null` (step 8) |
| `POST /api/crs/<id>/cancel` | cancels a CR that won't ship (step 7) |
| `POST /api/crs/<id>/reopen` | reopens a cancelled CR (step 7) |
| `GET /cr/<id>/api/chat` | the CR's chat (step 3b) |
| `POST /cr/<id>/api/chat` | `{ "author": "agent", "body": "..." }` answers the owner in the chat (step 3b) |
| `GET /api/crs/<id>/decisions` | a stream that sends the CR's approve, request changes, more comments sent and cancel as they happen (what `wait` uses) |

## Stopping

Only when the owner asks. `crdesk down` (inside the repo, or `--repo <repo>`)
stops serving that repo; its data stays. The hub stops when its last repo goes down, or with
`crdesk stop` (or `down --all`), which also removes its tailnet shares. A running `wait` then exits
with 1.

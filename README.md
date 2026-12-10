# crdesk

Review code changes on your own machine instead of in GitHub pull requests.

A coding agent puts its work up as change requests (CRs): a pair of commits (base and head) with
a description and a walkthrough. One CR, or a stack of small ones. You review them in your
browser, comment, and approve or request changes; the agent picks up your decision, fixes, and
sends a new revision. Only approved CRs go to `main`, so GitHub only ever sees finished commits.

## What you get
- **One hub for all your repos**, on one port: a home page listing every CR with its state
  (not reviewed, changes requested, approved, changed since approval), filterable.
- **A page per CR** with:
  - a **Guide** view: the agent's walkthrough of the change in story order, with code from any
    file inline, highlighted, and commentable. Small changes are listed under "Other changes"; a
    check makes sure no changed line is left out ("Not covered");
  - a **Diff** view: [diffx](https://github.com/wong2/diffx), where you comment on any line;
  - comment threads: reply to the agent, resolve and reopen;
  - the CR's **description** next to it;
  - **revisions**: each round of fixes is a new revision; view "changes since revision N" or an
    older revision;
  - **Approve / Request changes**, pinned to the revision you saw.
- **The agent waits for you**: `wait` exits the moment you click Approve or Request changes, so
  the agent picks up your decision without you telling it. Works with any coding agent.
- **Light / dark / system** theme, and a layout for **phones**.
- **Your other devices** through `tailscale serve` (tailnet only). The hub itself only listens on
  `127.0.0.1`.
- **Your data stays local**: each repo's review data lives in a git-ignored folder inside it.
- **Update notice**: the pages show a toast when a newer release of the hub is on GitHub.

## Requirements
Node 22+, git. Optional: the `gh` CLI, logged in, for the update notice.

## Install
Once, in this folder:

```bash
npm link
```

This puts the command named in `package.json` (`bin`) on your PATH, linked to this folder (it
runs whatever is checked out here). `npm unlink -g` with that name removes it. Without it, use
`node <this folder>/bin/main.js` instead of the command.

## Use
In the repo you want reviewed:

```bash
<command> up [--tailnet]   # start the hub (adding this repo, if you're in one) and print the links
<command> status           # links, or "not running"
<command> down             # stop serving this repo; down --all stops the hub
<command> wait --cr 017    # wait for Approve (exit 10) or Request changes (exit 11) on CR-017
<command> update           # pull, rebuild and restart the hub
<command> --help           # every command and option
```

Coding agents follow [docs/agent-guide.md](docs/agent-guide.md).

## Updates
The hub checks the latest GitHub release of its `origin` remote, at most once an hour, through
`gh`. A release tagged `vX.Y.Z` newer than `version` in `package.json` shows a toast with a link;
closing it hides that release. To publish one: set `version` in `package.json`, push it to `main`,
then `gh release create vX.Y.Z`. To update, click **Update** on the toast or run `<command> update`;
the page reloads once the hub is back (the log is `update.log` in the hub's state folder).

## Credits
Built on a fork of [diffx](https://github.com/wong2/diffx) by wong2 (MIT), kept in `diffx/` with its license.

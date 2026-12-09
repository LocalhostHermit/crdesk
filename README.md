# Local review hub (name TBD)

Review code changes on your own machine instead of in GitHub pull requests.

Work is split into change requests (CRs), one local branch each: a single CR, or a stack of
small CRs. One review page shows a tab per CR with:
- a **Guide** view: a written walkthrough with the diff inline, checked to cover every changed line;
- a **Diff** view: [diffx](https://github.com/wong2/diffx), where you leave inline comments;
- **Approve / Request changes** buttons. An approval pins the commit; new commits make it stale.

Only approved CRs go to `main`. GitHub only ever sees finished commits.

## Requirements
Node 22+, git.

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
<command> up [--tailnet]   # start the hub (or add this repo to it) and print the links
<command> status           # links, or "not running"
<command> down             # stop serving this repo; down --all stops the hub
<command> wait --cr 017    # wait for Approve (exit 10) or Request changes (exit 11) on CR-017
```

Coding agents follow [docs/agent-guide.md](docs/agent-guide.md).

## Credits
Built on a fork of [diffx](https://github.com/wong2/diffx) by wong2 (MIT), kept in `diffx/` with its license.

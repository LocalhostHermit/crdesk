# Local review hub (name TBD)

Review code changes on your own machine instead of in GitHub pull requests.

Work is split into change requests (CRs), one local branch each: a single CR, or a stack of
small CRs. One review page shows a tab per CR with:
- a **Guide** view: a written walkthrough with the diff inline, checked to cover every changed line;
- a **Diff** view: [diffx](https://github.com/wong2/diffx), where you leave inline comments;
- **Approve / Request changes** buttons. An approval pins the commit; new commits make it stale.

Only approved CRs go to `main`. GitHub only ever sees finished commits.

## Status
Early development. Nothing runs yet.

## Requirements
Node 22+, git.

## Credits
Built on a fork of [diffx](https://github.com/wong2/diffx) by wong2 (MIT), kept in `diffx/` with its license.

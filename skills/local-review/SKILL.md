---
name: local-review
description: "Local code review without GitHub PRs: start the hub for a repo, create a change request (CR) from commits, read the owner's comments, reply, add revisions, and wait for the owner's approval or requested changes. Use when the user asks to put changes up for review, to start a review, to check or answer review comments, or invokes /local-review."
user_invocable: true
---

# Local review

The instructions live in one agent-neutral guide in the hub's repo. This skill's folder is
inside that repo; find it from the skill's base directory (usually a symlink, so resolve it):

```bash
HUB=$(realpath "<this skill's base directory>/../..")
```

Read `$HUB/docs/agent-guide.md` and follow it.

In Claude Code: start the hub with `run_in_background: true`, and after handing over a CR or a
revision run `node "$HUB/bin/wait.js" --cr <id> --repo <repo> --port $PORT` with `run_in_background: true` too, so you
are woken the moment the owner approves (exit 10) or requests changes (exit 11).

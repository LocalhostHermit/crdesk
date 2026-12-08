# Local review hub (name TBD)

Local code review on top of diffx: a review page per repo with one tab per change request (CR),
a Guide view and a Diff view, comments, and Approve / Request changes. No GitHub PRs.

## Review workflow (required)
- Every change is a small local branch `cr-NNN-slug`, based on `main` or on the previous open CR.
  Never commit on `main`. Don't push review branches.
- The owner reviews and approves each CR. Never mark a comment resolved; the owner does that.
- Push to `main` only when the owner says "push", and only CRs that are approved (not stale), in order.
- **Never open GitHub pull requests, not even drafts.**
- Before any push: `git log <range> --format='%ae %ce' | grep -v users.noreply.github.com` must print nothing.

## diffx fork (`diffx/`)
- `diffx/` is our fork of wong2/diffx (MIT), imported with `git subtree --squash`. Keep its
  `LICENSE` and copyright notice.
- We don't send changes upstream. Keep fork changes small and don't reformat or restructure
  upstream code, so `git subtree pull` merges stay easy. A CR may change the fork and our code together.
- Take upstream updates as their own CR: `git subtree pull --prefix=diffx diffx-upstream main --squash`.
  `diffx-upstream` is fetch-only; never push to it, never open PRs there.
- Build it with `npm run build:diffx` (pnpm through npx, `--frozen-lockfile`). Its dependencies
  are pinned by `diffx/pnpm-lock.yaml`; don't add or bump any without asking.
- Our code outside `diffx/`: Node built-ins only, plus the fork.

## Rules for the code
- Servers bind to `127.0.0.1` only. Remote access is `tailscale serve --http` (tailnet only),
  never `tailscale funnel`, never `0.0.0.0`.
- Must work for any git repo and for a single CR, not only for stacks.
- The project name is undecided: it appears only in `lib/name.js`, `package.json`, `.gitignore`
  and the data folder name in `skills/local-review/SKILL.md`.
- Code comments describe what the code does now, not future plans.

## Agent skill (`skills/local-review/SKILL.md`)
- It tells agents how to use the hub: start it, create CRs, read comments, reply, add revisions.
- Any CR that changes how an agent uses the hub (API, commands, URLs, rules) updates the skill in
  the same CR. The skill describes only what works at that commit.

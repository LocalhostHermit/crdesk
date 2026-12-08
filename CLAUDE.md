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

## Rules for the code
- diffx (`diffx-cli`) is a pinned dependency and runs **unchanged**. Extend it from outside
  (proxy, wrapper), never by patching its files.
- No other runtime dependencies. Node built-ins only.
- Servers bind to `127.0.0.1` only. Remote access is `tailscale serve --http` (tailnet only),
  never `tailscale funnel`, never `0.0.0.0`.
- Must work for any git repo and for a single CR, not only for stacks.
- The project name is undecided: it appears only in `lib/name.js`, `package.json` and `.gitignore`.

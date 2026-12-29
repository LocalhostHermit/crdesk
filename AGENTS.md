> **Here to use this hub to review work in another repo or project?** Follow
> [docs/agent-guide.md](docs/agent-guide.md). The rest of this file is for working *on* the hub.

# Developing crdesk

Local code review on top of diffx: a home page listing every change request (CR) of a repo, one
page per CR with its diff, description, comments and Approve / Request changes. No GitHub PRs.

## Review workflow (required)
- Work on a local branch with any name; never commit on `main`, and don't push review branches.
- Every change is a small CR: a commit range (base, head). Stacked CRs can be consecutive
  commits on one branch: CR-1 is `main..c1`, CR-2 is `c1..c2`, and so on. A fix to an earlier CR
  means rewriting that branch (fix the commit, rebase the rest) and adding a revision to each CR
  whose commits changed.
- The owner reviews and approves each CR. Never mark a comment resolved; the owner does that.
- Push only when the owner says "push", and only CRs that are approved (not stale), in order. The
  push goes to `next`, never to `main` (see Pushing).
- **Never open GitHub pull requests, not even drafts.**
- Before any push: `git log <range> --format='%ae %ce' | grep -v users.noreply.github.com` must print nothing.

## diffx fork (`diffx/`)
- `diffx/` started as a fork of wong2/diffx (MIT), imported with `git subtree --squash`. Keep its
  `LICENSE` and copyright notice.
- `diffx/` is our own code now: change, reformat or restructure it freely. It has grown too far
  from upstream to merge either way, so we neither send changes upstream nor pull updates from it.
  Never push to the `diffx-upstream` remote or open PRs there.
- Build it with `npm run build:diffx` (pnpm through npx, `--frozen-lockfile`). Its dependencies
  are pinned by the root `pnpm-lock.yaml`; don't add or bump any without asking.
- Our code outside `diffx/` and `site/`: Node built-ins only, plus the fork. `worker/` has no
  packages either; it runs on Cloudflare Workers.

## Website (`site/`)
- A React + Vite project of its own, published by `.github/workflows/site.yml` to GitHub Pages
  when `main` changes it and on each published release. Build it with `npm run build:site` into `site/dist/`.
- Its dependencies are pinned by the root `pnpm-lock.yaml`; don't add or bump any without asking.
- It serves the repo's `install.sh` and `install.ps1` at `/install.sh` and `/install.ps1`; there is no
  second copy.

## Shared dependencies
- `diffx/` and `site/` are one pnpm workspace (`pnpm-workspace.yaml`) with one lockfile at the
  root. Packages both use (React, Vite, TypeScript and their types) are named once in the
  workspace file's `catalog:`, and both `package.json` files say `"catalog:"` for them.
- The colours both use are in `shared/colors.css`, imported by the app's `global.css` and the
  site's `styles.css`.

## Rules for the code
- Servers bind to `127.0.0.1` only. Remote access is `tailscale serve --http` (tailnet only),
  never `tailscale funnel`, never `0.0.0.0`.
- Must work for any git repo and for a single CR, not only for stacks.
- The project is named crdesk. The code reads the name from `lib/name.js` (command, data folder,
  refs, state); `package.json`, `package-lock.json`, `.gitignore`, `skills/crdesk/` and the docs spell
  it out. Earlier names are listed in `lib/name.js`, so
  `lib/migrate.js` can move data saved under them.
- Code comments describe what the code does now, not future plans.
- Before handing a CR over, run `npm test`, plus `npm run build:diffx` for changes to `diffx/` and
  `npm run build:site` for changes to `site/`, and say in the description what was run.

## Active installs (`lib/telemetry.js`, `worker/`)
- A running hub sends `crdesk.dev/api/ping` one ping a day: an install id, the version, OS and CPU
  type. A change to what it sends, or to how it's turned off, updates the Privacy page
  (`site/src/pages/Privacy.tsx`), the README and `crdesk --help` in the same CR.
- `worker/` is the Cloudflare Worker that receives it. It's deployed by hand with wrangler, only
  with the owner's OK; a change to it reaches crdesk.dev only then, not by pushing. Its setup
  (database, signing key, rate-limit rule) is in the owner's local `.crdesk/worker-ops.md`, which
  is never committed.

## Agent guide (`docs/agent-guide.md`)
- It tells any coding agent how to use the hub: start it, create CRs, read comments, reply, wait
  for the owner, add revisions. `crdesk install` copies it into each agent's file; for Claude
  Code, `lib/claude-plugin.js` builds a plugin around it. `skills/crdesk/` is only where
  `lib/migrate.js` points installs from before the plugin, which linked to it.
- Any CR that changes how an agent uses the hub (API, commands, URLs, rules) updates the guide in
  the same CR. The guide describes only what works at that commit.

## Pushing
When the owner says "push", push the top of the approved stack to the branch `next`
(`git push origin <top>:refs/heads/next`). It's a fast-forward whenever `next` was promoted; if a
failed run left commits on it that the stack no longer has, ask the owner before force-pushing.
`.github/workflows/promote.yml` then:
1. runs `.github/workflows/test.yml` on the six platforms (the tests here run on one);
2. if they pass and `next` is a fast-forward of `main`, moves `main` to it;
3. if `package.json` there sets a version with no release yet, creates the release (see Releases).

It pushes and releases with the `PROMOTE_TOKEN` secret (a fine-grained token with Contents and
Workflows read/write on this repo only; without Workflows, GitHub refuses a push that changes
`.github/workflows`), so the workflows below start as they would for the owner. Without
it, `main` doesn't move. Wait for the Promote run (`gh run list --commit <full sha>`), check `main`
is at the top commit, then mark each CR shipped, in order. If the tests fail, `main` stays where it
was: fix it in a revision, get it approved, and push `next` again.

## Releases
Only when the owner asks for one. One CR sets `version` in `package.json` (and
`package-lock.json`) to X.Y.Z and adds `releases/X.Y.Z.md`, the release notes. The owner reviews
the notes there. They end with a share block only if it holds the exact text the owner gave or
approved. Once that CR is approved and pushed, Promote creates vX.Y.Z on the version commit with
those notes. Check that the release workflows below finish and attach their files.

`.github/workflows/release.yml` then:
- runs `.github/workflows/binaries.yml`, which builds crdesk as a single executable
  (`scripts/build-binary.mjs`, Node 26) on six runners and attaches each to the release:
  `crdesk-X.Y.Z-{linux,macos}-{x64,arm64}` and `crdesk-X.Y.Z-windows-{x64,arm64}.exe`;
- writes `Formula/crdesk.rb` in localhosthermit/homebrew-tap for the four macOS and Linux files
  (`scripts/formula.sh`, with the checksums GitHub publishes), pushing with the
  `HOMEBREW_TAP_DEPLOY_KEY` secret on this repo (the private half of a deploy key with write access
  to the tap only). Without it, the formula has to be updated by hand;
- builds `crdesk-X.Y.Z.tar.gz` with `scripts/package.sh` (the built pages and only the run-time
  packages) and attaches it. Installs by `install.sh` or Homebrew from before 0.4.0 update to 0.4.0
  or later with it, which then moves them to the executable.

Before that, `test.yml` (run by Promote) runs the tests on the same six platforms, then builds the
executable and runs it, installs it with `install.sh` or `install.ps1`, updates it, and installs it
with the formula where the runner has Homebrew.

`.github/workflows/share-release.yml` waits for a full release's own workflows to succeed, then
starts localhosthermit.dev's Share release workflow, which posts the release on Bluesky and X if
its notes end with a share block (`<!-- share`, then `bluesky: …` and `x: …` lines, then `-->`;
format in localhosthermit.dev's `docs/sharing.md`). Publishing the release publishes those posts,
with no other review, so only add a share block with the exact text the owner gave or approved.
Without one, nothing is shared.

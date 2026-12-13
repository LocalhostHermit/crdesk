# Security

## Reporting a problem
Report security problems privately, through
[GitHub's private vulnerability reporting](https://github.com/shree-venkatesh/crdesk/security/advisories/new),
not in a public issue. Include the crdesk version (`crdesk --version`), your system, and the
steps that show the problem.

## Supported versions
Fixes go into the latest release. `crdesk update` installs it.

## What crdesk exposes
- The hub listens on `127.0.0.1` only, so other machines can't reach it.
- `crdesk up --tailnet` shares it on your Tailscale network with `tailscale serve`, to devices on
  your tailnet only. crdesk never uses `tailscale funnel`, which would put it on the internet.
- The hub has no login. Anyone who can reach its port can read and act on your reviews, including
  other programs and users on the same machine.
- Review data stays in each repo's git-ignored `.crdesk/` folder, and the hub's state in
  `~/.local/state/crdesk/` (`%LOCALAPPDATA%\crdesk` on Windows).
- The install scripts and `crdesk update` download releases from GitHub over HTTPS and check them
  against the SHA-256 GitHub publishes.

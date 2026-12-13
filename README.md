# crdesk

Review code changes on your own machine instead of in GitHub pull requests.

Website: [crdesk.dev](https://crdesk.dev)

A coding agent puts its work up as change requests (CRs): a pair of commits (base and head) with
a description and a walkthrough. One CR, or a stack of small ones (consecutive commits on one
branch). You review them in your browser, comment, and approve or request changes; the agent
picks up your decision, fixes, and sends a new revision. Only approved CRs go to `main`, so GitHub
only ever sees finished commits.

## What you get
- **One hub for all your repos**, on one port. Its home page groups CRs by repo, what needs your
  review first, with each CR's state, revision, size, open threads and last update. Tabs for
  All, Needs review, Changes requested, Approved and Shipped (the agent marks a CR shipped once
  it pushes it), and a search box.
- **A page per CR** with:
  - a **Guide** view: the agent's walkthrough of the change in story order, with code from any
    file inline, highlighted, and commentable. Small changes are listed under "Other changes",
    and a check makes sure no changed line is left out ("Not covered", collapsed);
  - a **Diff** view, split or unified, with a file tree;
  - the CR's **description** in a side panel you can resize;
  - **revisions**: each round of fixes is a new revision; view "changes since revision N" or an
    older revision; the description lists every revision with its time and note; moving a CR
    onto new commits with the same changes (a restack) keeps its revision and approval;
  - **Approve / Request changes / Undo**, pinned to the revision you saw; comments you add after
    requesting changes are marked "Not sent to the agent yet" until you press **Send to agent**;
  - the branch that holds the CR's commits, in the header.
- **Comments**:
  - on one line, or on a block of lines (drag across the line numbers);
  - threads: reply to the agent, resolve and reopen; edit your comment or reply until the agent
    answers it;
  - a list of every comment in the corner: click one to jump to it; resolved ones are in their
    own collapsed group, and a setting hides them in the diff;
  - "just now" / "5m ago" times, with the full date, time and zone on hover;
  - **Copy comments** puts them all on the clipboard as text.
- **The agent waits for you**: `crdesk wait` exits the moment you click Approve or Request
  changes, so the agent picks up your decision without you telling it. Works with any coding
  agent; a Claude Code skill is included.
- **Getting started**: with no CRs yet, the home page shows how to get the first one. The first
  time there are CRs, it offers a short tour; the **?** button replays it.
- **Light / dark / system** theme, and a layout for **phones**.
- **Your other devices** through `tailscale serve` (tailnet only). The hub itself only listens on
  `127.0.0.1`.
- **Your data stays local**: each repo's review data lives in a git-ignored `.crdesk/` folder
  inside it; the hub's own state is in `~/.local/state/crdesk/` (`%LOCALAPPDATA%\crdesk` on
  Windows).
- **Updates**: a toast when a newer release is out, with an **Update** button that works however
  you installed it.

## Requirements
git. A clone also needs Node 22+. Optional: the `gh` CLI, logged in, for the update notice on a
private fork; Tailscale, to reach the hub from your other devices.

## Install
crdesk is one executable file, with Node built in, for macOS, Linux and Windows on x64 or arm64.

With one command on macOS or Linux:

```bash
curl -fsSL https://crdesk.dev/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://crdesk.dev/install.ps1 | iex
```

Each downloads the latest release's file for your system and checks it against the checksum GitHub
publishes for it. `install.sh` puts it at `~/.local/bin/crdesk`; `install.ps1` puts it in
`%LOCALAPPDATA%\Programs\crdesk` and adds that folder to your PATH. No root or admin needed. The
scripts ([install.sh](install.sh), [install.ps1](install.ps1)) are short if you want to read them
first; `CRDESK_BIN` and `CRDESK_VERSION` change where they install and which release. An install by
`install.sh` from before 0.4.0, in `~/.local/share/crdesk`, moves to the executable on its next
update.

With Homebrew (macOS or Linux):

```bash
brew install shree-venkatesh/tap/crdesk
```

It installs the same executable, and `crdesk update` runs `brew upgrade` for you.

Or from a clone:

```bash
git clone https://github.com/shree-venkatesh/crdesk.git
cd crdesk
npm run build:diffx   # builds the pages (fetches pnpm and the build packages)
npm link              # puts `crdesk` on your PATH, linked to this folder
```

`npm unlink -g crdesk` removes the command. Without it, run `node <this folder>/bin/main.js`
instead of `crdesk`.

Coming from the earlier name, review-hub? Nothing to do: when the hub starts, it moves your
review data, state and the `npm link` over to crdesk.

## Use
In the repo you want reviewed:

```bash
crdesk up [--tailnet]   # start the hub (adding this repo, if you're in one) and print the links
crdesk status           # links, or "not running"
crdesk down             # stop serving this repo; down --all stops the hub
crdesk wait --cr 017    # wait for Approve (exit 10) or Request changes (exit 11) on CR-017
crdesk update           # update the way you installed it, and restart the hub
crdesk guide            # print the guide for coding agents
crdesk --help           # every command and option
```

`up` starts the hub in the background and returns. Outside a git repo it starts the hub with the
repos it already serves.

### With a coding agent
Agents follow [docs/agent-guide.md](docs/agent-guide.md): start the hub, create CRs through its
API, read and answer comments, add revisions, and run `crdesk wait` until you decide. Point your
agent at the guide once, with its name:

```bash
crdesk install claude-code   # then /crdesk in Claude Code
```

| Agent | Command | Writes |
|---|---|---|
| Claude Code | `crdesk install claude-code` | `~/.claude/skills/crdesk/SKILL.md` |
| Codex | `crdesk install codex` | `~/.agents/skills/crdesk/SKILL.md` |
| Cursor | `crdesk install cursor` | `.cursor/skills/crdesk/SKILL.md` in the repo |
| GitHub Copilot | `crdesk install copilot` | `~/.agents/skills/crdesk/SKILL.md` |
| OpenCode | `crdesk install opencode` | `~/.config/opencode/commands/crdesk.md` |
| Gemini CLI | `crdesk install gemini` | `~/.gemini/commands/crdesk.toml` |
| Windsurf | `crdesk install windsurf` | `~/.codeium/windsurf/global_workflows/crdesk.md` |
| Cline | `crdesk install cline` | `~/.cline/data/workflows/crdesk.md` |
| Aider | `crdesk install aider` | adds the guide to `read:` in `~/.aider.conf.yml` |

`--project` writes the file into the repo you're in instead of your home folder (Cursor always
does). Each file holds the whole guide, a path to the hub that stays the same across updates, and
the crdesk version that wrote it. An agent that finds a different version reinstalls the file and
reads it again; `crdesk update` rewrites the files itself, and `crdesk up` points out any that are
out of date. Files you edited are never rewritten without `--force`. A file that's already there and different is left alone unless you pass `--force`.

## Credits
Built on a fork of [diffx](https://github.com/wong2/diffx) by wong2 (MIT), kept in `diffx/` with its license.

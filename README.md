<h1><img src="site/public/favicon.svg" width="32" height="32" alt=""> crdesk</h1>

**Local code review hub for your coding agent.**

crdesk turns your coding agent's commits into change requests (CRs) you review in your browser,
on your own machine. Open source, local, and it works with any agent.

[Website](https://crdesk.dev) · [Install](#install) · [Releases](https://crdesk.dev/releases.html)

[![A CR in crdesk: the agent's walkthrough on the left, a comment thread on lines 2 to 4 where the agent answered, and Approve at the top right](site/public/media/review.jpg)](https://crdesk.dev)

## How a review goes
1. Your agent commits its work and puts it up as a CR, with a description and a walkthrough.
2. You read the walkthrough, comment on lines, and press **Request changes**.
3. The agent answers in your threads and sends revision 2.
4. You compare revision 2 with the one you last saw, and press **Approve**.
5. When you say so, the agent pushes the approved commits. GitHub only ever sees finished work.

The agent knows the moment you decide: in Claude Code the crdesk plugin tells it, and other agents run `crdesk wait`, which exits on Approve or Request changes.

## Install
macOS or Linux:

```bash
curl -fsSL https://crdesk.dev/install.sh | sh
```

Windows, in PowerShell:

```powershell
irm https://crdesk.dev/install.ps1 | iex
```

Homebrew:

```bash
brew install localhosthermit/tap/crdesk
```

Each one installs a single executable with Node built in, for x86-64 or ARM64, and checks it against
the checksum GitHub publishes. You only need git.

<details>
<summary>Where it goes, and options</summary>

- `install.sh` puts `crdesk` in `~/.local/bin`; `install.ps1` puts `crdesk.exe` in
  `%LOCALAPPDATA%\Programs\crdesk` and adds that folder to your PATH. No root or admin.
- `CRDESK_BIN` picks another folder, and `CRDESK_VERSION` another release.
- Both scripts are short: [install.sh](install.sh), [install.ps1](install.ps1).
- An `install.sh` install from before 0.4.0 (in `~/.local/share/crdesk`) moves to the executable
  on its next `crdesk update`.

</details>

## Start
In the repo you want reviewed:

```bash
crdesk up                      # start the hub and print its link
crdesk install claude-code     # once: teach your agent to use it
```

Then ask your agent for a review, e.g. `/crdesk` in Claude Code. The hub's home page lists every
repo you've added, and the first time there's a CR it offers a short tour.

## What you get
- **One hub for every repo and every agent.** One process holds every review, on one port (and
  the next one for previews). The
  home page lists every repo's CRs, repos that need you first, with tabs for each state and a
  search box. Several agents or sessions can put up CRs at once, and each hears your decision on
  its own CRs.
- **The walkthrough:** the agent explains the change step by step, as a story, with the code
  inline. A check makes sure no changed line is left out. In split view, code that removes and
  adds lines is shown side by side. The sidebar lists the steps, so you can jump to one.
- **Threads:** comment on a line or a range, and the agent replies. **Comment and send** sends one
  comment to the agent at once. You decide when a thread is resolved.
- **Chat:** next to the description, a chat with the agent about the CR as a whole. Each message
  reaches the agent at once, and it answers there.
- **Revisions:** each round of fixes is a revision. Compare it with the one you last reviewed.
- **The description:** what changed and how it was tested, kept with each revision.
- **Your decision:** Approve or Request changes, pinned to the revision you saw. Comments you add
  after requesting changes wait until you press **Send to agent**, and Approve asks first if any
  haven't been sent.
- **Stacks:** CRs can build on each other. They're listed in stack order, and once you approve one,
  **Next CR** opens the next.
- **Cancel:** drop a CR you don't want, or reopen it later. The agent moves any CRs stacked on it
  onto its base.
- **Diff view** too, split or unified, with a file tree.
- **Previews:** when the agent runs the app a CR changes, **Preview** (above the code) shows it in
  a tab of the side panel, next to the diff, or in a new tab. It's served on a port of its own, so it can't act on the hub.
- **Light, dark and phone layouts.** Reach the hub from your phone with `crdesk up --tailnet`,
  which shares it on your Tailscale network only.
- **Local:** the hub listens on `127.0.0.1`. Each repo's reviews live in a git-ignored `.crdesk/`
  folder inside it.
- **Updates:** a notice when a new release is out, and an **Update** button that works however
  you installed it.

## Agents
Any agent that can read a file and run a command can use crdesk. One command sets one up:

| Agent | Command | Writes |
|---|---|---|
| Claude Code | `crdesk install claude-code` | a plugin (skill, and a monitor that tells Claude when you decide), installed with `claude plugin install` |
| Codex | `crdesk install codex` | `~/.agents/skills/crdesk/SKILL.md` |
| Cursor | `crdesk install cursor` | `.cursor/skills/crdesk/SKILL.md` in the repo |
| GitHub Copilot | `crdesk install copilot` | `~/.agents/skills/crdesk/SKILL.md` |
| OpenCode | `crdesk install opencode` | `~/.config/opencode/commands/crdesk.md` |
| Gemini CLI | `crdesk install gemini` | `~/.gemini/commands/crdesk.toml` |
| Windsurf | `crdesk install windsurf` | `~/.codeium/windsurf/global_workflows/crdesk.md` |
| Cline | `crdesk install cline` | `~/.cline/data/workflows/crdesk.md` |
| Aider | `crdesk install aider` | adds the guide to `read:` in `~/.aider.conf.yml` |

Any other agent: paste this prompt. The agent saves the guide as a skill of its own, as
`crdesk install` does for the agents above, and refreshes it when crdesk's version changes.

```text
Install crdesk as a skill for yourself, the way `crdesk install` does for other agents. Run `crdesk --version` and `crdesk guide`. In the folder where you load skills or rules for every project, save the guide's full output, unchanged, as a skill named crdesk that you use when I ask to put work up for review, open a CR, or mention crdesk. Put this line at its top, with the version filled in: "crdesk guide, version X. Before anything else, run `crdesk --version`. If it prints another version, run `crdesk guide`, replace the guide in this file with its output, update this line, and follow the new guide." Then tell me where you saved it.
```

<details>
<summary>How the agent files stay current</summary>

Each file holds the whole guide, a path to crdesk that survives updates, and the version that wrote
it. An agent that finds a different version reinstalls the file and reads it again. `crdesk update`
rewrites the files itself, and switches a Claude Code skill from before 0.4.2 to the plugin (then
restart Claude Code). `crdesk up` points out any that are out of date. `--project` writes
the file into the repo you're in instead of your home folder (Cursor always does). A file you
edited is left alone unless you pass `--force`.

</details>

## Commands

```bash
crdesk up [--tailnet]      # start the hub (adding this repo) and print the links
crdesk start [--tailnet]   # start the hub with the repos it already serves
crdesk status              # the links, or "not running"
crdesk down                # stop serving this repo
crdesk stop                # stop the hub
crdesk wait --cr 017       # wait for Approve (exit 10), Request changes (11), a cancel (12) or a chat message (13)
crdesk watch [--agent ID]  # print a line for each decision on the repo's CRs (agent plugins run it)
crdesk serve --repo <repo> # run the hub in the foreground
crdesk install <agent>     # set up a coding agent; with no agent, list them
crdesk update              # update the way you installed it, and restart the hub
crdesk uninstall [--purge] # remove crdesk (asks first); --purge also deletes review data
crdesk guide               # print the guide for coding agents
crdesk telemetry [on|off]  # the daily ping that counts active installs: show it, or turn it on or off
crdesk --help              # every command and option
```

The hub keeps its own state in `~/.local/state/crdesk/` (`%LOCALAPPDATA%\crdesk` on Windows, or
`$XDG_STATE_HOME/crdesk` if that's set).

Once a day the running hub sends crdesk.dev a random install id, its version, OS and CPU type, so we can count active installs; nothing about your code or reviews. `crdesk telemetry off`, `DO_NOT_TRACK=1` or `CRDESK_NO_TELEMETRY=1` turns it off, and it's off when `CI` is set. The [privacy page](https://crdesk.dev/privacy) has the details.

## Build from source
Needs Node 22+.

```bash
git clone https://github.com/localhosthermit/crdesk.git
cd crdesk
npm run build:diffx   # builds the pages (fetches pnpm and the build packages)
npm link              # puts `crdesk` on your PATH, linked to this folder
```

`npm unlink -g crdesk` removes the command. [AGENTS.md](AGENTS.md) has the project's rules, and
`site/` is the website.

## Bugs and ideas
Found a bug, or want something crdesk doesn't do? [Open an issue](https://github.com/localhosthermit/crdesk/issues/new/choose).
For a security problem, follow [SECURITY.md](SECURITY.md) instead.

## License and credits
crdesk is MIT licensed: see [LICENSE](LICENSE). The review page started as a fork of
[diffx](https://github.com/wong2/diffx) by wong2 (MIT), in `diffx/`.

Light mode uses the [Catppuccin](https://github.com/catppuccin/catppuccin) Latte palette and
follows its style guide (MIT). Dark mode uses colours from GitHub's
[Primer](https://github.com/primer/primitives) (MIT), and diffs use GitHub's light and dark syntax
themes as packaged by [Shiki](https://github.com/shikijs/textmate-grammars-themes) (MIT).

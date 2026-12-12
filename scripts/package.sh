#!/usr/bin/env bash
# Builds the release file crdesk-<version>.tar.gz from a git ref: the repo at that ref, the built
# pages (diffx/dist), and only the packages the hub needs at run time (node_modules, flat, no
# build tools). The website (site/) is left out. Homebrew installs this file; it needs only node to
# run.
#   scripts/package.sh <ref> <version> [out-dir]
set -euo pipefail

ref="$1"
version="$2"
out="$(cd "${3:-.}" && pwd)"
name="crdesk-$version"
pnpm=(npx -y pnpm@10.32.1)

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git archive --format=tar --prefix="$name/" "$ref" | tar -x -C "$work"
dir="$work/$name"

# build with every package, then keep diffx's run-time ones only. The workspace shares one
# lockfile, and the hoisted install puts them in the top node_modules, which Node finds from
# diffx/dist.
"${pnpm[@]}" --dir "$dir" install --frozen-lockfile
"${pnpm[@]}" --dir "$dir" --filter diffx-cli run build
find "$dir" -name node_modules -type d -prune -exec rm -rf {} +
"${pnpm[@]}" --dir "$dir" install --prod --frozen-lockfile --ignore-scripts --config.node-linker=hoisted --filter diffx-cli
rm -rf "$dir/site"

tar -C "$work" -cf - "$name" | gzip -n -9 > "$out/$name.tar.gz"
echo "$out/$name.tar.gz"

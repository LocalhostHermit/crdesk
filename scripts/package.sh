#!/usr/bin/env bash
# Builds the release file crdesk-<version>.tar.gz from a git ref: the repo at that ref, the built
# pages (diffx/dist), and only the packages the hub needs at run time (diffx/node_modules, flat,
# no build tools). Homebrew installs this file; it needs only node to run.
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

# build with every package, then keep the run-time ones only
"${pnpm[@]}" --dir "$dir/diffx" install --frozen-lockfile
"${pnpm[@]}" --dir "$dir/diffx" run build
rm -rf "$dir/diffx/node_modules"
"${pnpm[@]}" --dir "$dir/diffx" install --prod --frozen-lockfile --ignore-scripts --config.node-linker=hoisted

tar -C "$work" -cf - "$name" | gzip -n -9 > "$out/$name.tar.gz"
echo "$out/$name.tar.gz"

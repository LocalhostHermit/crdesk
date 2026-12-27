#!/bin/sh
# Installs crdesk from its latest GitHub release, for the current user, without root:
#
#   curl -fsSL https://crdesk.dev/install.sh | sh
#
# It downloads crdesk as one executable file for this system, checks it against the checksum GitHub
# publishes for it, and puts it at ~/.local/bin/crdesk. Run it again, or run `crdesk update`, to
# update.
#   CRDESK_BIN       the folder for the command (default ~/.local/bin)
#   CRDESK_VERSION   a release to install, like 0.4.0 (default: the latest)
# Needs curl, and sha256sum or shasum. macOS and Linux, on x86-64 or ARM64; on Windows, use install.ps1.
#
# Releases before 0.4.0 installed a folder in ~/.local/share/crdesk (CRDESK_HOME); this removes it.
set -eu

repo=localhosthermit/crdesk
api=${CRDESK_API:-https://api.github.com} # another server with GitHub's API, for tests
bindir=${CRDESK_BIN:-$HOME/.local/bin}
old=${CRDESK_HOME:-$HOME/.local/share/crdesk}

fail() {
  echo "crdesk install: $*" >&2
  exit 1
}

command -v curl >/dev/null 2>&1 || fail "needs curl"
if command -v sha256sum >/dev/null 2>&1; then
  sha256() { sha256sum "$1" | cut -d' ' -f1; }
elif command -v shasum >/dev/null 2>&1; then
  sha256() { shasum -a 256 "$1" | cut -d' ' -f1; }
else
  fail "needs sha256sum or shasum"
fi

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=macos ;;
  *) fail "this script is for macOS and Linux; on Windows, use install.ps1" ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) fail "no crdesk build for $(uname -m)" ;;
esac
# a shell running under Rosetta reports x86_64 on an Apple Silicon Mac
if [ "$os" = macos ] && [ "$arch" = x64 ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then
  arch=arm64
fi

if [ -n "${CRDESK_VERSION:-}" ]; then
  url="$api/repos/$repo/releases/tags/v${CRDESK_VERSION#v}"
else
  url="$api/repos/$repo/releases/latest"
fi
# One JSON field per line, so plain sed and awk can read it.
release=$(curl -fsSL "$url" | tr ',{}[]' '\n\n\n\n\n') || fail "couldn't read the release from GitHub"
field() { sed -n "s/^[[:space:]]*\"$1\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p"; }
version=$(printf '%s\n' "$release" | field tag_name | head -n 1)
version=${version#v}
[ -n "$version" ] || fail "couldn't read the release from GitHub"
name="crdesk-$version-$os-$arch"
# the size, digest and download address that follow the asset's name
asset=$(printf '%s\n' "$release" | awk -v n="\"$name\"" '$0 ~ /"name"/ && index($0, n) { found = 1 } found && /"(size|digest|browser_download_url)"/ { print }')
sum=$(printf '%s\n' "$asset" | field digest | head -n 1)
download=$(printf '%s\n' "$asset" | field browser_download_url | head -n 1)
size=$(printf '%s\n' "$asset" | sed -n 's/^[[:space:]]*"size"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' | head -n 1)
case "$sum" in
  sha256:*) sum=${sum#sha256:} ;;
  *) fail "crdesk $version has no $name with a checksum" ;;
esac
[ -n "$download" ] || fail "crdesk $version has no $name"

exe="$bindir/crdesk"
previous=$("$exe" --version 2>/dev/null || true)
if [ "$previous" = "$version" ] && [ ! -L "$exe" ]; then
  echo "crdesk $version is already installed"
  exit 0
fi

mkdir -p "$bindir"
tmp=$(mktemp "$bindir/.crdesk.XXXXXX")
trap 'rm -f "$tmp"' EXIT
echo "downloading crdesk $version for $os-$arch${size:+ ($((size / 1048576)) MB)}..."
# curl's progress bar goes to stderr; show it only when that's a terminal
if [ -t 2 ]; then
  curl -fSL --progress-bar -o "$tmp" "$download" || fail "couldn't download $download"
else
  curl -fsSL -o "$tmp" "$download" || fail "couldn't download $download"
fi
[ "$(sha256 "$tmp")" = "$sum" ] || fail "the download's checksum doesn't match the release"
chmod 755 "$tmp"
mv -f "$tmp" "$exe" # replaces an older crdesk, or the link an install before 0.4.0 left
trap - EXIT
echo "installed crdesk $version at $exe"

# the folder an install before 0.4.0 used: its versions and the "current" link
if [ -L "$old/current" ]; then
  rm -rf "$old/current" "$old"/[0-9]* "$old"/.download.*
  rmdir "$old" 2>/dev/null || true
  echo "removed the earlier install in $old"
fi

case ":$PATH:" in
  *":$bindir:"*)
    found=$(command -v crdesk 2>/dev/null || true)
    [ "$found" = "$exe" ] || echo "another crdesk comes first on your PATH: $found"
    ;;
  *) echo "$bindir isn't on your PATH: add it in your shell's profile to run crdesk" ;;
esac
if [ -z "$previous" ]; then
  echo "start it in a repo with: crdesk up"
  echo "then set up your coding agent once, e.g.: crdesk install claude-code (crdesk install lists the others)"
fi

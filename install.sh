#!/bin/sh
# Installs crdesk from its latest GitHub release, for the current user, without root:
#
#   curl -fsSL https://raw.githubusercontent.com/shree-venkatesh/crdesk/main/install.sh | sh
#
# The release goes in ~/.local/share/crdesk/<version>, with "current" linking to it, and the
# crdesk command is linked into ~/.local/bin. Run it again, or run `crdesk update`, to update.
#   CRDESK_HOME      the folder for releases (default ~/.local/share/crdesk)
#   CRDESK_BIN       the folder for the command (default ~/.local/bin)
#   CRDESK_VERSION   a release to install, like 0.3.1 (default: the latest)
# Needs node 22 or newer, curl and tar. macOS and Linux.
set -eu

repo=shree-venkatesh/crdesk
home=${CRDESK_HOME:-$HOME/.local/share/crdesk}
bindir=${CRDESK_BIN:-$HOME/.local/bin}

fail() {
  echo "crdesk install: $*" >&2
  exit 1
}

for tool in curl tar node; do
  command -v "$tool" >/dev/null 2>&1 || fail "needs $tool"
done
major=$(node -p 'process.versions.node.split(".")[0]')
[ "$major" -ge 22 ] || fail "needs node 22 or newer (this is node $(node --version))"

if [ -n "${CRDESK_VERSION:-}" ]; then
  api="releases/tags/v${CRDESK_VERSION#v}"
else
  api=releases/latest
fi
release=$(curl -fsSL "https://api.github.com/repos/$repo/$api") || fail "couldn't read the release from GitHub"

# version, file URL and sha256 of the release file, from GitHub's answer
info=$(printf '%s' "$release" | node -e '
  let s = "";
  process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const r = JSON.parse(s);
    const version = String(r.tag_name).replace(/^v/, "");
    const file = (r.assets || []).find((a) => a.name === `crdesk-${version}.tar.gz`);
    if (!file || !/^sha256:/.test(file.digest || "")) process.exit(1);
    console.log(version, file.browser_download_url, file.digest.slice(7));
  });
') || fail "the release has no crdesk file with a checksum"
set -- $info
version=$1
url=$2
sum=$3

if [ "$(readlink "$home/current" 2>/dev/null || true)" = "$version" ] && [ -f "$home/$version/package.json" ]; then
  echo "crdesk $version is already installed"
  exit 0
fi

mkdir -p "$home" "$bindir"
tmp=$(mktemp -d "$home/.download.XXXXXX")
trap 'rm -rf "$tmp"' EXIT

echo "downloading crdesk $version..."
curl -fsSL -o "$tmp/crdesk.tar.gz" "$url" || fail "couldn't download $url"
got=$(node -e 'const h = require("crypto").createHash("sha256"); h.update(require("fs").readFileSync(process.argv[1])); console.log(h.digest("hex"))' "$tmp/crdesk.tar.gz")
[ "$got" = "$sum" ] || fail "the download's checksum doesn't match the release"
tar -xzf "$tmp/crdesk.tar.gz" -C "$tmp"
printf '{"bin": "%s"}\n' "$bindir" > "$tmp/crdesk-$version/.install.json"

# Switch "current" to the new version. The one it replaces stays, so a hub still running from it
# keeps working until it restarts; older ones go.
previous=$(readlink "$home/current" 2>/dev/null || true)
rm -rf "$home/$version"
mv "$tmp/crdesk-$version" "$home/$version"
ln -sfn "$version" "$home/current"
for dir in "$home"/[0-9]*; do
  name=${dir##*/}
  [ "$name" = "$version" ] || [ "$name" = "$previous" ] || rm -rf "$dir"
done
ln -sfn "$home/current/bin/main.js" "$bindir/crdesk"

echo "installed crdesk $version in $home/$version"
case ":$PATH:" in
  *":$bindir:"*)
    found=$(command -v crdesk 2>/dev/null || true)
    [ "$found" = "$bindir/crdesk" ] || echo "another crdesk comes first on your PATH: $found"
    ;;
  *) echo "$bindir isn't on your PATH: add it in your shell's profile to run crdesk" ;;
esac
if [ -z "$previous" ]; then
  echo "start it in a repo with: crdesk up"
  echo "then set up your coding agent once, e.g.: crdesk install claude-code (crdesk install lists the others)"
fi

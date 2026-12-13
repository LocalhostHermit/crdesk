#!/usr/bin/env bash
# Prints the Homebrew formula (Formula/crdesk.rb in shree-venkatesh/homebrew-tap) for one release:
# Homebrew downloads the single executable for the Mac or Linux machine it runs on, checks its
# SHA-256, and puts it in bin/. The release workflow writes the tap's formula with it.
#   scripts/formula.sh <version> <base-url> <sums-file>
# <base-url> is where the files are, e.g. https://github.com/shree-venkatesh/crdesk/releases/download/v0.4.0;
# <sums-file> has a "<sha256>  <file name>" line (sha256sum's format) for each of
# crdesk-<version>-{macos,linux}-{arm64,x64}.
set -euo pipefail
version="$1"
base="$2"
sums="$3"

entry() {
  local name="crdesk-$version-$1"
  local sum
  sum="$(awk -v n="$name" '$2 == n || $2 == "*" n { print $1 }' "$sums")"
  [[ "$sum" =~ ^[0-9a-f]{64}$ ]] || { echo "formula.sh: no checksum for $name in $sums" >&2; exit 1; }
  printf '      url "%s/%s"\n      sha256 "%s"\n' "$base" "$name" "$sum"
}

# each one first, so a missing checksum stops the script
mac_arm="$(entry macos-arm64)"
mac_intel="$(entry macos-x64)"
linux_arm="$(entry linux-arm64)"
linux_intel="$(entry linux-x64)"

cat <<EOF
# Written by crdesk's release workflow (scripts/formula.sh in shree-venkatesh/crdesk) for each
# release; edits here are replaced by the next one.
class Crdesk < Formula
  desc "Review your coding agent's changes locally, as change requests, instead of in GitHub PRs"
  homepage "https://crdesk.dev"
  version "$version"
  license "MIT"

  on_macos do
    on_arm do
$mac_arm
    end
    on_intel do
$mac_intel
    end
  end

  on_linux do
    on_arm do
$linux_arm
    end
    on_intel do
$linux_intel
    end
  end

  def install
    # one executable file, with Node built in
    bin.install Dir["crdesk-*"].first => "crdesk"
  end

  def caveats
    <<~EOS
      Start the hub in a repo you want reviewed:
        crdesk up

      Set up your coding agent once, e.g. for Claude Code (then /crdesk):
        crdesk install claude-code
      crdesk install lists the other agents.

      To update, use \`crdesk update\` (or the Update button on the page): it runs
      \`brew upgrade crdesk\` and restarts the hub. If you run \`brew upgrade\` yourself,
      restart the hub afterwards: crdesk down --all && crdesk up
    EOS
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/crdesk --version").strip
  end
end
EOF

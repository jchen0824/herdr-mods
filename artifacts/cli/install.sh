#!/bin/sh
# Installs herdr-artifact from a GitHub release of herdr-mods:
#
#   curl -fsSL https://raw.githubusercontent.com/jchen0824/herdr-mods/main/artifacts/cli/install.sh | sh
#
# The latest herdr-artifact-v* release, or a version given as the first
# argument or HERDR_ARTIFACT_VERSION. Into ~/.local/bin, or
# HERDR_ARTIFACT_INSTALL_DIR. HERDR_ARTIFACT_DOWNLOAD_URL and
# HERDR_ARTIFACT_RELEASES_API point elsewhere (tests).
set -eu

program=herdr-artifact
repo=jchen0824/herdr-mods
tag_prefix="$program-v"
download=${HERDR_ARTIFACT_DOWNLOAD_URL:-https://github.com/$repo/releases/download}
api=${HERDR_ARTIFACT_RELEASES_API:-https://api.github.com/repos/$repo/releases?per_page=100}
bin=${HERDR_ARTIFACT_INSTALL_DIR:-$HOME/.local/bin}
version=${1:-${HERDR_ARTIFACT_VERSION:-}}

say() { printf '%s\n' "$*"; }
fail() { say "$program: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "needs $1"; }
need curl
need tar
need uname

os=$(uname -s)
arch=$(uname -m)
case "$os-$arch" in
  Darwin-arm64 | Darwin-aarch64) target=aarch64-apple-darwin ;;
  Linux-x86_64 | Linux-amd64) target=x86_64-unknown-linux-musl ;;
  Linux-aarch64 | Linux-arm64) target=aarch64-unknown-linux-musl ;;
  *) fail "no release build for $os on $arch. Builds exist for macOS on Apple Silicon and Linux on x86_64 and aarch64; build from source instead (artifacts/cli/README.md)." ;;
esac

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
  else fail "needs sha256sum or shasum to verify the download"; fi
}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp" "$bin/$program.new"' EXIT

if [ -z "$version" ]; then
  curl -fsSL "$api" -o "$tmp/releases.json" || fail "cannot list releases at $api"
  # Newest first, so the first matching tag is the latest release.
  tag=$(grep -o "\"tag_name\": *\"${tag_prefix}[^\"]*\"" "$tmp/releases.json" | head -n 1 | sed 's/.*: *"\(.*\)"/\1/')
  [ -n "$tag" ] || fail "no $tag_prefix* release found at $api"
  version=${tag#"$tag_prefix"}
fi
version=${version#"$tag_prefix"}
version=${version#v}
tag="$tag_prefix$version"
asset="$program-$version-$target.tar.gz"

curl -fsSL "$download/$tag/$asset" -o "$tmp/$asset" || fail "no $asset in release $tag ($download/$tag/$asset)"
curl -fsSL "$download/$tag/SHA256SUMS" -o "$tmp/SHA256SUMS" || fail "no SHA256SUMS in release $tag"
want=$(awk -v f="$asset" '$2 == f || $2 == "*" f { print $1 }' "$tmp/SHA256SUMS")
[ -n "$want" ] || fail "SHA256SUMS in release $tag does not list $asset"
[ "$(sha256 "$tmp/$asset")" = "$want" ] || fail "checksum mismatch for $asset: the download is damaged or was changed. Nothing was installed."

tar -xzf "$tmp/$asset" -C "$tmp" "$program" || fail "$asset does not hold $program"
mkdir -p "$bin"
cp "$tmp/$program" "$bin/$program.new"
chmod 755 "$bin/$program.new"
mv -f "$bin/$program.new" "$bin/$program"
say "$program $version installed into $bin/$program."

case ":$PATH:" in
  *":$bin:"*) say "$bin is on your PATH." ;;
  *) say "$bin is not on your PATH. Add it, or run $bin/$program." ;;
esac
say "Agents: $program --skill. People: $program --help."

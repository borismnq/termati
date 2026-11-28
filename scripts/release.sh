#!/usr/bin/env bash
# Build Termati.app, zip it, and publish a GitHub Release so it can be
# downloaded from anywhere with curl / gh.
#
# Usage:
#   ./scripts/release.sh              # tag from package.json (v0.1.0)
#   ./scripts/release.sh v0.2.0       # explicit tag
#   ./scripts/release.sh --skip-build # reuse existing release bundle
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="${TERMATI_REPO:-borismnq/termati}"
SKIP_BUILD=0
TAG=""

for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=1 ;;
    -h|--help)
      cat <<'EOF'
Build Termati.app, zip it, and publish a GitHub Release.

Usage:
  ./scripts/release.sh              # tag from package.json (v0.1.0)
  ./scripts/release.sh v0.2.0       # explicit tag
  ./scripts/release.sh --skip-build # reuse existing release bundle
EOF
      exit 0
      ;;
    v*)
      TAG="$arg"
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      echo "Usage: $0 [vX.Y.Z] [--skip-build]" >&2
      exit 1
      ;;
  esac
done

if [[ -z "$TAG" ]]; then
  VERSION=$(node -p "require('./package.json').version")
  TAG="v${VERSION}"
fi

ASSET="Termati-macos-${TAG}.zip"
APP="src-tauri/target/release/bundle/macos/Termati.app"

command -v gh >/dev/null || { echo "gh CLI required (https://cli.github.com)" >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Run: gh auth login" >&2; exit 1; }

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  echo "==> Building ${TAG}"
  export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/src-tauri/target}"
  # shellcheck disable=SC1090
  . "$HOME/.cargo/env"
  npm run tauri -- build
else
  echo "==> Skipping build (using existing bundle)"
fi

[[ -d "$APP" ]] || { echo "Missing app bundle: $APP" >&2; exit 1; }

echo "==> Zipping → ${ASSET}"
rm -f "$ASSET"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$ASSET"

if gh release view "$TAG" -R "$REPO" >/dev/null 2>&1; then
  echo "==> Release ${TAG} exists — uploading asset"
  gh release upload "$TAG" "$ASSET" -R "$REPO" --clobber
else
  echo "==> Creating release ${TAG}"
  gh release create "$TAG" "$ASSET" \
    -R "$REPO" \
    --title "Termati ${TAG#v}" \
    --generate-notes
fi

DOWNLOAD_URL=$(gh api "repos/${REPO}/releases/tags/${TAG}" \
  --jq ".assets[] | select(.name==\"${ASSET}\") | .browser_download_url")

echo
echo "Published ${TAG}"
echo "Download (curl):"
echo "  curl -fsSL -L -o ${ASSET} \"${DOWNLOAD_URL}\""
echo "  unzip ${ASSET}"
echo "  xattr -dr com.apple.quarantine Termati.app"
echo
echo "Or always latest:"
echo "  gh release download -R ${REPO} -p 'Termati-macos-*.zip' --clobber"

#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -p "require('./packages/desktop/package.json').version")"
TAG="v${VERSION}"
NOTES="${1:-Kite ${TAG} 桌面端更新：支持企业轻中台协同、员工 AI 数字分身与一键在线更新。}"

echo "==> Building Kite ${TAG}..."
pnpm build

mkdir -p packages/desktop/dist-release
touch packages/desktop/dist-release/.metadata_never_index

ELECTRON_DIST="$(ls -d node_modules/.pnpm/electron@*/node_modules/electron/dist | head -n 1 || true)"
if [ -n "$ELECTRON_DIST" ]; then
  echo "==> Packaging macOS arm64 using local Electron cache: ${ELECTRON_DIST}"
  pnpm --filter @relay-space/desktop exec electron-builder --mac --arm64 -c.electronDist="../../${ELECTRON_DIST}"
else
  pnpm --filter @relay-space/desktop exec electron-builder --mac --arm64
fi

DMG="packages/desktop/dist-release/Kite-${VERSION}-arm64.dmg"
ZIP="packages/desktop/dist-release/Kite-${VERSION}-arm64-mac.zip"

if [ ! -f "$DMG" ] || [ ! -f "$ZIP" ]; then
  echo "Expected release artifacts not found: $DMG / $ZIP" >&2
  exit 1
fi

echo "==> Publishing GitHub Release ${TAG}..."
if gh release view "$TAG" >/dev/null 2>&1; then
  gh release upload "$TAG" "$DMG" "$ZIP" --clobber
  gh release edit "$TAG" --notes "$NOTES"
else
  gh release create "$TAG" "$DMG" "$ZIP" \
    --title "Kite ${TAG}" \
    --notes "$NOTES"
fi

LSREG="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
if [ -d "packages/desktop/dist-release/mac-arm64/Kite.app" ]; then
  [ -x "$LSREG" ] && "$LSREG" -u "packages/desktop/dist-release/mac-arm64/Kite.app" >/dev/null 2>&1 || true
  rm -rf "packages/desktop/dist-release/mac-arm64"
fi

echo "==> Done! Release published: https://github.com/zhouap88-png/kite/releases/tag/${TAG}"

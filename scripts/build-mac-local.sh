#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

# A local Apple Silicon build should not use the developer's certificate or publish.
export CSC_IDENTITY_AUTO_DISCOVERY=false
unset CSC_NAME CSC_LINK CSC_KEY_PASSWORD CSC_INSTALLER_LINK CSC_INSTALLER_KEY_PASSWORD
unset APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID APPLE_API_KEY APPLE_API_KEY_ID
unset APPLE_API_ISSUER APPLE_KEYCHAIN APPLE_KEYCHAIN_PROFILE GH_TOKEN GITHUB_TOKEN
pnpm build
pnpm --filter @relay-space/desktop exec electron-builder --mac --arm64 --publish never \
  -c.afterPack="$PWD/packages/desktop/scripts/sign-local-app.cjs"

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Prevents macOS Spotlight (mds) and LaunchServices (lsregister) from indexing
// temporary dist-release build bundles alongside /Applications/Kite.app.
exports.default = async function afterAllArtifactBuild(buildResult) {
  const outDir =
    buildResult?.outDir || path.resolve(__dirname, '..', 'dist-release');
  try {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, '.metadata_never_index'), '', 'utf-8');
  } catch {
    // ignore
  }

  if (process.platform !== 'darwin') return [];

  const lsreg =
    '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
  if (!fs.existsSync(lsreg)) return [];

  for (const sub of ['mac-arm64', 'mac', 'mac-universal']) {
    const appBundle = path.join(outDir, sub, 'Kite.app');
    if (fs.existsSync(appBundle)) {
      try {
        execFileSync(lsreg, ['-u', appBundle], { stdio: 'ignore' });
      } catch {
        // ignore unregister errors
      }
    }
  }
  return [];
};

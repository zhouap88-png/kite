const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

// This hook belongs to dist:mac:local only. A dash asks codesign for an ad hoc
// signature. Sign nested code first, so the outer seal matches the finished app.
module.exports = async function signLocalApp({ appOutDir }) {
  const expected = path.resolve(__dirname, '..', 'dist-release', 'mac-arm64');
  if (fs.realpathSync(appOutDir) !== expected) {
    throw new Error('Only sign a local build inside dist-release/mac-arm64');
  }
  const app = path.join(expected, 'Kite.app');
  const frameworks = path.join(app, 'Contents', 'Frameworks');
  function sign(file) {
    if (fs.realpathSync(file) !== file) throw new Error('Unexpected link in build output');
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--timestamp=none', file]);
  }
  const electron = path.join(frameworks, 'Electron Framework.framework', 'Versions', 'A');
  const libraries = path.join(electron, 'Libraries');
  for (const name of fs.readdirSync(libraries)) {
    if (name.endsWith('.dylib')) sign(path.join(libraries, name));
  }
  sign(path.join(electron, 'Helpers/chrome_crashpad_handler'));
  sign(path.join(frameworks, 'Squirrel.framework/Versions/A/Resources/ShipIt'));
  for (const extension of ['.framework', '.app']) {
    for (const name of fs.readdirSync(frameworks)) {
      if (name.endsWith(extension)) sign(path.join(frameworks, name));
    }
  }
  sign(app);
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  console.log('Kite local build verified with an ad hoc signature. No Developer ID or notarization.');
};

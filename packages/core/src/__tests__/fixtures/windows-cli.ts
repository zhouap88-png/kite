import fs from 'node:fs';
import path from 'node:path';

/** A local npm-style shim. Kite resolves the JS entry point without a batch shell. */
export function writeWindowsCli(binDir: string, name: string, source: string): string {
  const entry = path.join('node_modules', name, 'cli.mjs');
  fs.mkdirSync(path.dirname(path.join(binDir, entry)), { recursive: true });
  fs.writeFileSync(path.join(binDir, entry), source);
  const shim = path.join(binDir, name + '.cmd');
  fs.writeFileSync(shim, '@node "%~dp0' + entry + '" %*\r\n');
  return shim;
}

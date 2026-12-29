import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const dest = path.join(root, 'packages/desktop/dist-release/kite-check.mjs');

export async function buildQuickCheck() {
  const license = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').trim().replaceAll('\r\n', '\n');
  const banner = `/*
Run with Node.js 22.12+ and Git: node kite-check.mjs
This local example uses a temporary Git repository and the Kite verification gate.
Source: https://github.com/zhouap88-png/kite/blob/main/scripts/quick-check.mjs
Rebuild with pnpm dist:check from the matching release tag.

${license}
*/`;
  const result = await build({
    root, configFile: false, envFile: false, publicDir: false, logLevel: 'warn',
    build: {
      write: false, ssr: true, target: 'node22', minify: false,
      rollupOptions: {
        input: path.join(root, 'scripts/quick-check.mjs'),
        external: (id) => id.startsWith('node:'),
        treeshake: { moduleSideEffects: (id) => !id.startsWith('node:') },
        output: { format: 'es' },
      },
    },
  });
  const [file] = result.output;
  if (result.output.length !== 1 || file.type !== 'chunk' || file.dynamicImports.length ||
      file.imports.some(id => !id.startsWith('node:')) ||
      Object.keys(file.modules).some(id => id.replaceAll('\\', '/').includes('/node_modules/'))) {
    throw new Error('The quick check must be a single file with only Node built-ins.');
  }
  return `${banner}\n${file.code}`;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = await buildQuickCheck();
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, source);
  console.log('Wrote', path.relative(root, dest), Buffer.byteLength(source), 'bytes');
}

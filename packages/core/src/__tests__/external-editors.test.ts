import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildOpenInAppArgs,
  detectAvailableExternalApps,
} from '../runtime/external-editors.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u09-apps-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('U-09 external IDE & terminal discovery and safe open args', () => {
  it('detects installed macOS IDE bundles (including CN variants) and includes terminal + finder', () => {
    const appsDir = makeTempDir();
    fs.mkdirSync(path.join(appsDir, 'Qoder CN IDE.app'));
    fs.mkdirSync(path.join(appsDir, 'Trae CN.app'));

    const detected = detectAvailableExternalApps([appsDir], 'darwin');
    const ids = detected.map((a) => a.id);
    expect(ids).toContain('qoder');
    expect(ids).toContain('trae');
    expect(ids).toContain('terminal');
    expect(ids).toContain('finder');
    expect(ids).not.toContain('cursor');
  });

  it('builds safe open -a arguments without shell interpolation and rejects unknown app ids', () => {
    const appsDir = makeTempDir();
    const targetDir = makeTempDir();
    const cursorBundle = path.join(appsDir, 'Cursor.app');
    fs.mkdirSync(cursorBundle);

    const cmd = buildOpenInAppArgs('cursor', targetDir, [appsDir], 'darwin');
    expect(cmd).toEqual({
      command: 'open',
      args: ['-a', cursorBundle, targetDir],
    });

    const finderCmd = buildOpenInAppArgs('finder', targetDir, [appsDir], 'darwin');
    expect(finderCmd).toEqual({
      command: 'open',
      args: [targetDir],
    });

    expect(() =>
      buildOpenInAppArgs('unknown_app' as never, targetDir, [appsDir], 'darwin')
    ).toThrow();
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyStarterTemplate,
  listStarterTemplates,
  loadCustomAgents,
  loadVerifyConfig,
  loadWorkspaceSkills,
} from '../index.js';

describe('U-15 .kite/ engineering starter templates', () => {
  it('lists built-in starter templates and detects package.json scripts for fullstack-ts', () => {
    const templates = listStarterTemplates();
    expect(templates.length).toBeGreaterThanOrEqual(3);
    expect(templates.map((t) => t.id)).toContain('fullstack-ts');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-starter-ts-'));
    try {
      fs.writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({
          name: 'demo-app',
          scripts: { typecheck: 'tsc --noEmit', test: 'vitest run' },
        }),
        'utf-8'
      );
      fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n', 'utf-8');

      const res = applyStarterTemplate(dir, 'fullstack-ts');
      expect(res.ok).toBe(true);
      expect(res.writtenFiles).toContain('.kite/verify.json');
      expect(res.writtenFiles).toContain('.kite/skills/tdd-bugfix/SKILL.md');
      expect(res.writtenFiles).toContain('.kite/agents/security-auditor.md');

      const verifyCfg = loadVerifyConfig(dir, dir);
      expect(verifyCfg?.commands).toEqual(['pnpm typecheck', 'pnpm test']);

      const skills = loadWorkspaceSkills(dir);
      expect(skills.some((s) => s.name === 'tdd-bugfix')).toBe(true);

      const agents = loadCustomAgents(dir);
      expect(agents.some((a) => a.name === '安全审计专家')).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('never overwrites existing user .kite/verify.json unless overwrite: true is set', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-starter-safe-'));
    try {
      fs.mkdirSync(path.join(dir, '.kite'), { recursive: true });
      const customVerify = JSON.stringify({ commands: ['custom-check --strict'] });
      fs.writeFileSync(path.join(dir, '.kite/verify.json'), customVerify, 'utf-8');

      const safeRes = applyStarterTemplate(dir, 'python-service');
      expect(safeRes.ok).toBe(true);
      expect(safeRes.skippedFiles).toContain('.kite/verify.json');
      expect(fs.readFileSync(path.join(dir, '.kite/verify.json'), 'utf-8')).toBe(customVerify);

      const forceRes = applyStarterTemplate(dir, 'python-service', { overwrite: true });
      expect(forceRes.writtenFiles).toContain('.kite/verify.json');
      expect(fs.readFileSync(path.join(dir, '.kite/verify.json'), 'utf-8')).toContain('pytest');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

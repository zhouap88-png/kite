import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadVerifyConfig, runHarnessVerificationGate } from '../runtime/harness-gate.js';
import { getVerificationStatus, type HarnessAttestation } from '../shared.js';

describe('verification configuration and handoff evidence', () => {
  let repo: string;
  let config: string;

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-verification-'));
    fs.mkdirSync(path.join(repo, '.kite'));
    config = path.join(repo, '.kite/verify.json');
  });

  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  it('allows unconfigured handoffs and preserves the actual git changes without a passing stamp', async () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
    git('init', '-b', 'main');
    const file = path.join(repo, 'value.txt');
    fs.writeFileSync(file, '0\n');
    git('add', 'value.txt');
    git('-c', 'user.email=test@kite.local', '-c', 'user.name=Tester', 'commit', '-m', 'init');
    fs.writeFileSync(file, '42\n');

    const result = await runHarnessVerificationGate(repo, repo);
    expect(result).toMatchObject({
      passed: true, configured: false, runs: [],
      attestation: {
        verificationStatus: 'unverified', verifiedByHarness: false, verificationRuns: [],
        touchedFiles: ['value.txt'], diffStat: expect.stringContaining('value.txt'),
      },
    });
  });

  it.each([
    '{',
    'null',
    '{}',
    '{"commands":"true"}',
    '{"commands":[]}',
    '{"commands":["   "]}',
    '{"commands":["true", ""]}',
    '{"commands":["echo marker>should-not-exist", true]}',
    '{"commands":["true"],"timeoutMs":"1000"}',
    '{"commands":["true"],"timeoutMs":-1}',
    '{"commands":["true"],"timeoutMs":0}',
    '{"commands":["true"],"timeoutMs":1.5}',
    '{"commands":["true"],"timeoutMs":2147483648}',
  ])('allows a handoff but executes nothing for an invalid config %s', async (contents) => {
    fs.writeFileSync(config, contents);
    expect(loadVerifyConfig(repo, repo)).toBeNull();
    expect(await runHarnessVerificationGate(repo, repo)).toMatchObject({
      passed: true, configured: false, runs: [],
      attestation: { verificationStatus: 'invalid_config', verifiedByHarness: false, verificationRuns: [] },
    });
    expect(fs.existsSync(path.join(repo, 'should-not-exist'))).toBe(false);
  });

  it('distinguishes an unreadable config from a missing file', async () => {
    fs.mkdirSync(config);
    const result = await runHarnessVerificationGate(repo, repo);
    expect(result.attestation.verificationStatus).toBe('invalid_config');
    expect(result.passed).toBe(true);
  });

  it.each([false, true])('rejects NUL in any argument before running earlier commands (fallback: %s)', async (fallback) => {
    const worktree = path.join(repo, 'worktree');
    fs.mkdirSync(path.join(worktree, '.kite'), { recursive: true });
    fs.writeFileSync(path.join(worktree, '.kite/verify.json'), JSON.stringify({
      commands: ['echo marker>should-not-exist', 'echo invalid\0command'],
    }));
    if (fallback) fs.writeFileSync(config, JSON.stringify({ commands: ['echo checked'] }));

    const result = await runHarnessVerificationGate(repo, worktree);
    expect(fs.existsSync(path.join(worktree, 'should-not-exist'))).toBe(false);
    expect(result.passed).toBe(true);
    expect(result.attestation.verificationStatus).toBe(fallback ? 'passed' : 'invalid_config');
    expect(result.runs.map((run) => run.command)).toEqual(fallback ? ['echo checked'] : []);
  });

  it('keeps worktree precedence and runs valid root checks when the local config is unusable', async () => {
    const worktree = path.join(repo, 'worktree');
    fs.mkdirSync(path.join(worktree, '.kite'), { recursive: true });
    const local = path.join(worktree, '.kite/verify.json');
    fs.writeFileSync(config, JSON.stringify({ commands: ['  exit 0  ', 'exit 3', 'exit 4'] }));
    fs.writeFileSync(local, JSON.stringify({ commands: ['  exit 0  '], timeoutMs: 10_000 }));
    expect(loadVerifyConfig(repo, worktree)).toEqual({ commands: ['exit 0'], timeoutMs: 10_000 });
    const passed = await runHarnessVerificationGate(repo, worktree);
    expect(passed.attestation).toMatchObject({
      verificationStatus: 'passed', verifiedByHarness: true, verificationRuns: [{ command: 'exit 0', exitCode: 0 }],
    });

    fs.writeFileSync(local, '{"commands":[true]}');
    const blocked = await runHarnessVerificationGate(repo, worktree);
    expect(blocked).toMatchObject({
      configured: true, passed: false, failedCommand: 'exit 3',
      runs: [{ command: 'exit 0', exitCode: 0 }, { command: 'exit 3', exitCode: 3 }],
      attestation: { verificationStatus: 'failed', verifiedByHarness: false },
    });
  });

  it('respects a blocking preHandoff hook even without a verify config', async () => {
    fs.writeFileSync(path.join(repo, '.kite/hooks.json'), '{"preHandoff":[{"command":"exit 4"}]}');
    expect(await runHarnessVerificationGate(repo, repo)).toMatchObject({
      passed: false, failedCommand: 'exit 4', runs: [],
      attestation: { verificationStatus: 'failed', verifiedByHarness: false },
    });
  });
});

describe('verification status of persisted and remote handoff attestations', () => {
  const run = { command: 'pnpm test', exitCode: 0, durationMs: 25, outputSnippet: '' };
  const legacy: HarnessAttestation = {
    verifiedByHarness: true, verificationRuns: [run], touchedFiles: [], diffStat: '', attestedAt: Date.now(),
  };

  it('accepts only positive, consistent attestations with nonempty executed commands', () => {
    expect(getVerificationStatus(legacy)).toBe('passed');
    expect(getVerificationStatus({ ...legacy, verificationStatus: 'passed' })).toBe('passed');
    expect(getVerificationStatus({ ...legacy, verificationStatus: 'failed' })).toBe('failed');
    expect(getVerificationStatus({ ...legacy, verificationStatus: 'invalid_config' })).toBe('invalid_config');
    expect(getVerificationStatus({ ...legacy, verificationStatus: 'unverified' })).toBe('unverified');
    expect(getVerificationStatus({ ...legacy, verifiedByHarness: false })).toBe('unverified');
    expect(getVerificationStatus({ ...legacy, verificationRuns: [run, { ...run, exitCode: 1 }] })).toBe('failed');
  });

  it('rejects empty, malformed and contradictory records without throwing', () => {
    expect(getVerificationStatus()).toBe('unverified');
    for (const verificationRuns of [[], null, 'invalid', [null], [{}], [{ ...run, command: '  ' }], [{ ...run, exitCode: '0' }]]) {
      expect(getVerificationStatus({ ...legacy, verificationRuns } as HarnessAttestation)).toBe('unverified');
    }
    expect(getVerificationStatus({ ...legacy, verificationStatus: 'passed', verificationRuns: [] })).toBe('unverified');
  });
});

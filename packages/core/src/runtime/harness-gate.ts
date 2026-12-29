import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { readProjectConfig } from './project-config.js';
import { execInSeatbeltSandbox } from './seatbelt-sandbox.js';
import { runLifecycleHooks } from './hooks-runner.js';
import { inspectBrowserPage, resolveLocalBrowserBinary } from './web-browser-harness.js';
import type { HarnessAttestation, HarnessCommandRun, PreviewProbeResult } from '../types.js';

const execFileAsync = promisify(execFile);

export interface VerifyConfig {
  commands: string[];
  timeoutMs?: number;
}

export interface HarnessGateResult {
  /** Whether the handoff is allowed. Only the attestation proves commands actually ran. */
  passed: boolean;
  configured: boolean;
  failedCommand?: string;
  failureOutput?: string;
  runs: HarnessCommandRun[];
  attestation: HarnessAttestation;
}

function parseVerifyConfig(contents: string): VerifyConfig | null {
  const parsed = JSON.parse(contents) as { commands?: unknown; timeoutMs?: unknown } | null;
  const { commands, timeoutMs } = parsed ?? {};
  if (
    !Array.isArray(commands) ||
    commands.length === 0 ||
    commands.some((cmd) => typeof cmd !== 'string' || !cmd.trim() || cmd.includes('\0'))
  ) {
    return null;
  }
  if (
    timeoutMs !== undefined &&
    (typeof timeoutMs !== 'number' || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647)
  ) {
    return null;
  }
  return { commands: commands.map((cmd: string) => cmd.trim()), timeoutMs };
}

// Prefer the worktree, then fall back to the repo. Remember any unusable file for the UI.
function resolveVerifyConfig(
  repoRoot: string,
  workingDir: string
): VerifyConfig | 'unverified' | 'invalid_config' {
  let found = false;
  for (const base of new Set([workingDir, repoRoot])) {
    const cfgPath = path.join(base, '.kite', 'verify.json');
    try {
      if (!fs.lstatSync(cfgPath, { throwIfNoEntry: false })) continue;
      found = true;
      if (!fs.statSync(cfgPath).isFile()) continue;
      const config = parseVerifyConfig(readProjectConfig(cfgPath));
      if (config) return config;
    } catch {
      // An unreadable or malformed worktree file can still fall back to a valid root config.
      found = true;
    }
  }
  return found ? 'invalid_config' : 'unverified';
}

export function loadVerifyConfig(repoRoot: string, workingDir: string): VerifyConfig | null {
  const result = resolveVerifyConfig(repoRoot, workingDir);
  return typeof result === 'string' ? null : result;
}

/**
 * Collects actual modified/added/deleted files directly from git in `workingDir`
 * so handoff cards carry host-verified truth instead of AI self-reported strings.
 */
export async function collectTouchedFiles(workingDir: string): Promise<{
  touchedFiles: string[];
  diffStat: string;
}> {
  // Git for Windows keeps its cwd open until the child exits. A failed probe
  // must not let callers remove a worktree while the other probe still uses it.
  const [status, stat] = await Promise.allSettled([
    execFileAsync('git', ['status', '--porcelain=v1', '-z'], { cwd: workingDir, windowsHide: true }),
    execFileAsync('git', ['-c', 'core.quotepath=false', 'diff', '--stat'], { cwd: workingDir, windowsHide: true }),
  ]);
  const statusOut = status.status === 'fulfilled' ? status.value.stdout : '';
  const statOut = stat.status === 'fulfilled' ? stat.value.stdout : '';
  const files = new Set<string>();
  // -z keeps raw UTF-8 filenames. For a rename/copy the destination
  // comes first, followed by a second NUL-terminated source path.
  const records = statusOut.split('\0');
  for (let i = 0; i < records.length; i++) {
    const item = records[i];
    if (item.length < 4) continue;
    files.add(item.slice(3));
    if (/[RC]/.test(item.slice(0, 2))) i++;
  }
  return {
    touchedFiles: Array.from(files),
    diffStat: statOut.trim().slice(0, 2000),
  };
}

/**
 * Runs deterministic host-enforced verification commands (`.kite/verify.json`) + `preHandoff` hooks
 * with the platform shell (Seatbelt on macOS) and records the actual exit codes.
 */
export async function runHarnessVerificationGate(
  repoRoot: string,
  workingDir: string,
  requirementId?: string,
  actorRole?: string
): Promise<HarnessGateResult> {
  const preHook = await runLifecycleHooks({
    repoRoot,
    cwd: workingDir,
    event: 'preHandoff',
    requirementId,
    actorRole,
  });
  const { touchedFiles, diffStat } = await collectTouchedFiles(workingDir);
  const runs: HarnessCommandRun[] = [];

  if (!preHook.allowed) {
    return {
      passed: false,
      configured: true,
      failedCommand: preHook.failedCommand ?? 'preHandoff hook',
      failureOutput: preHook.output,
      runs,
      attestation: {
        verificationStatus: 'failed',
        verifiedByHarness: false,
        touchedFiles,
        diffStat,
        verificationRuns: runs,
        attestedAt: Date.now(),
      },
    };
  }

  const cfg = resolveVerifyConfig(repoRoot, workingDir);
  if (typeof cfg === 'string') {
    return {
      passed: true,
      configured: false,
      runs,
      attestation: {
        verificationStatus: cfg,
        verifiedByHarness: false,
        touchedFiles,
        diffStat,
        verificationRuns: runs,
        attestedAt: Date.now(),
      },
    };
  }

  for (const cmd of cfg.commands) {
    const res = await execInSeatbeltSandbox(cmd, {
      cwd: workingDir,
      timeoutMs: cfg.timeoutMs ?? 120_000,
    });
    const snippet = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n').slice(0, 3000);
    runs.push({
      command: cmd,
      exitCode: res.exitCode,
      durationMs: res.durationMs,
      outputSnippet: snippet,
    });
    if (!res.ok) {
      return {
        passed: false,
        configured: true,
        failedCommand: cmd,
        failureOutput: snippet,
        runs,
        attestation: {
          verificationStatus: 'failed',
          verifiedByHarness: false,
          touchedFiles,
          diffStat,
          verificationRuns: runs,
          attestedAt: Date.now(),
        },
      };
    }
  }

  return {
    passed: true,
    configured: true,
    runs,
    attestation: {
      verificationStatus: 'passed',
      verifiedByHarness: true,
      touchedFiles,
      diffStat,
      verificationRuns: runs,
      attestedAt: Date.now(),
    },
  };
}

/**
 * Probes a local preview server URL (restricted strictly to loopback hosts) to verify
 * live HTTP reachability and extract page <title> as concrete visual/runtime evidence.
 */
export async function probeLocalPreviewUrl(
  rawUrl: string,
  timeoutMs = 4000,
  options?: { captureVisualScreenshot?: boolean; screenshotDir?: string; workspaceRoots?: readonly string[] }
): Promise<PreviewProbeResult> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { url: rawUrl, ok: false, status: 0, title: '', error: '非法预览 URL' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]')
  ) {
    return {
      url: rawUrl,
      ok: false,
      status: 0,
      title: '',
      error: '仅允许探测本机回环预览地址 (localhost / 127.0.0.1)',
    };
  }

  try {
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await res.text().catch(() => '')).slice(0, 16_000);
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body);
    let title = titleMatch?.[1] ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 120) : '';

    if (res.ok && options?.captureVisualScreenshot && resolveLocalBrowserBinary()) {
      const visual = await inspectBrowserPage({
        url: parsed.toString(),
        allowLocalhost: true,
        captureScreenshot: true,
        screenshotDir: options.screenshotDir,
        workspaceRoots: options.workspaceRoots,
        timeoutMs: 10_000,
      });
      if (visual.ok) {
        if (visual.title) title = visual.title;
        return {
          url: rawUrl,
          ok: true,
          status: res.status,
          title,
          screenshotPath: visual.screenshotPath,
          screenshotDataUrl: visual.screenshotDataUrl,
          consoleErrors: visual.consoleErrors,
          pageErrors: visual.pageErrors,
        };
      }
    }

    return {
      url: rawUrl,
      ok: res.ok,
      status: res.status,
      title,
      ...(res.ok ? {} : { error: `HTTP ${res.status}` }),
    };
  } catch (err) {
    return {
      url: rawUrl,
      ok: false,
      status: 0,
      title: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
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
  passed: boolean;
  configured: boolean;
  failedCommand?: string;
  failureOutput?: string;
  runs: HarnessCommandRun[];
  attestation: HarnessAttestation;
}

/**
 * Loads deterministic verification commands from `.kite/verify.json` in workingDir or repoRoot.
 */
export function loadVerifyConfig(repoRoot: string, workingDir: string): VerifyConfig | null {
  for (const base of [workingDir, repoRoot]) {
    const cfgPath = path.join(base, '.kite', 'verify.json');
    if (!fs.existsSync(cfgPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as {
        commands?: unknown[];
        timeoutMs?: number;
      };
      const commands = Array.isArray(parsed?.commands)
        ? parsed.commands.map(String).map((c) => c.trim()).filter(Boolean)
        : [];
      if (commands.length > 0) {
        return { commands, timeoutMs: parsed.timeoutMs };
      }
    } catch {
      // ignore malformed verify.json
    }
  }
  return null;
}

/**
 * Collects actual modified/added/deleted files directly from git in `workingDir`
 * so handoff cards carry host-verified truth instead of AI self-reported strings.
 */
export async function collectTouchedFiles(workingDir: string): Promise<{
  touchedFiles: string[];
  diffStat: string;
}> {
  try {
    const [{ stdout: statusOut }, { stdout: statOut }] = await Promise.all([
      execFileAsync('git', ['status', '--porcelain'], { cwd: workingDir }),
      execFileAsync('git', ['diff', '--stat'], { cwd: workingDir }),
    ]);
    const files = new Set<string>();
    for (const line of statusOut.split('\n')) {
      if (line.length > 3) {
        const raw = line.slice(3).trim();
        const arrowIdx = raw.indexOf(' -> ');
        files.add(arrowIdx >= 0 ? raw.slice(arrowIdx + 4).trim() : raw);
      }
    }
    return {
      touchedFiles: Array.from(files),
      diffStat: statOut.trim().slice(0, 2000),
    };
  } catch {
    return { touchedFiles: [], diffStat: '' };
  }
}

/**
 * Runs deterministic host-enforced verification commands (`.kite/verify.json`) + `preHandoff` hooks
 * inside the macOS Seatbelt sandbox, and builds a host-attested execution record.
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
        verifiedByHarness: false,
        touchedFiles,
        diffStat,
        verificationRuns: runs,
        attestedAt: Date.now(),
      },
    };
  }

  const cfg = loadVerifyConfig(repoRoot, workingDir);
  if (!cfg) {
    return {
      passed: true,
      configured: false,
      runs: [],
      attestation: {
        verifiedByHarness: true,
        touchedFiles,
        diffStat,
        verificationRuns: [],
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
  options?: { captureVisualScreenshot?: boolean; screenshotDir?: string }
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

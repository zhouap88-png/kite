import type { HandoffCardPayload, HarnessAttestation, VerificationStatus } from './types.js';

/** Older clients could mark empty runs as verified. Require actual successful command records too. */
export function getVerificationStatus(attestation?: HarnessAttestation | null): VerificationStatus {
  const status = attestation?.verificationStatus;
  const runs = attestation?.verificationRuns;
  if (status === 'failed') return 'failed';
  if (Array.isArray(runs) && runs.some((run) =>
    run?.exitCode === null || (typeof run?.exitCode === 'number' && run.exitCode !== 0)
  )) {
    return 'failed';
  }
  if (status === 'invalid_config') return 'invalid_config';
  if (
    (status !== undefined && status !== 'passed') ||
    attestation?.verifiedByHarness !== true ||
    !Array.isArray(runs) ||
    runs.length === 0
  ) {
    return 'unverified';
  }
  for (const run of runs) {
    if (typeof run?.command !== 'string' || !run.command.trim() || run.exitCode !== 0) {
      return 'unverified';
    }
  }
  return 'passed';
}

/** Only transitions out of build into review or completion run the verification gate. */
export function getHandoffVerificationStatus(
  handoff: Pick<HandoffCardPayload, 'fromStage' | 'toStage' | 'harnessAttestation'>
): VerificationStatus | null {
  if (handoff.fromStage !== 'build' || (handoff.toStage !== 'verify' && handoff.toStage !== 'done')) return null;
  return getVerificationStatus(handoff.harnessAttestation);
}

export const HANDOFF_VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  unverified: '未验证',
  invalid_config: '配置错误',
  passed: '宿主实测通过',
  failed: '校验失败',
};

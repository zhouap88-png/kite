import type { HarnessAttestation, VerificationStatus } from './types.js';

/** Older clients could mark empty runs as verified. Require actual successful command records too. */
export function getVerificationStatus(attestation?: HarnessAttestation | null): VerificationStatus {
  const status = attestation?.verificationStatus;
  const runs = attestation?.verificationRuns;
  if (status === 'failed') return 'failed';
  if (Array.isArray(runs) && runs.some((run) => typeof run?.exitCode === 'number' && run.exitCode !== 0)) {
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

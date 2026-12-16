import { describe, expect, it } from 'vitest';
import { isActiveWorkItem, isOpenBug } from '../state-machine/brigade-workflow.js';
import type { Requirement } from '../types.js';

describe('archived items are excluded from active workload and open-bug metrics (K-09)', () => {
  const items: Array<Pick<Requirement, 'kind' | 'stage'>> = [
    { kind: 'bug', stage: 'build' },
    { kind: 'bug', stage: 'done' },
    { kind: 'bug', stage: 'archived' },
    { kind: 'feature', stage: 'archived' },
    { kind: 'feature', stage: 'verify' },
  ];

  it('counts only live bugs as open bugs', () => {
    expect(items.filter(isOpenBug).length).toBe(1);
  });

  it('treats archived items as inactive workload', () => {
    expect(items.filter(isActiveWorkItem).length).toBe(2);
  });
});

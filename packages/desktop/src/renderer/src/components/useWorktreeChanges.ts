import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { MergePreflightResult, Requirement } from '@relay-space/core/shared';

interface Readers {
  onFetchDiff: () => Promise<string>;
  onCheckMerge?: () => Promise<MergePreflightResult>;
}

interface Changes {
  diffText: string;
  loadingDiff: boolean;
  mergePreflight: MergePreflightResult | null;
}

const reading: Changes = { diffText: '', loadingDiff: true, mergePreflight: null };

// Keep the diff and the preflight tied to the same refresh, including after a task
// switch or a return from an external editor. No project commands run on focus.
export function useWorktreeChanges(requirement: Requirement, enabled: boolean, readers: Readers) {
  const [changes, setChanges] = useState<Changes>(reading);
  const current = useRef<Readers | null>(null);
  const sequence = useRef(0);

  // App passes inline callbacks. Updating them must not start more Git processes.
  useLayoutEffect(() => {
    current.current = enabled ? readers : null;
    return () => { current.current = null; };
  });

  const refreshDiff = useCallback(async () => {
    const active = current.current;
    if (!active) return;
    const request = ++sequence.current;
    setChanges(reading);
    const [diff, preflight] = await Promise.allSettled([
      Promise.resolve().then(active.onFetchDiff),
      Promise.resolve().then(() => active.onCheckMerge?.() ?? null),
    ]);
    if (request !== sequence.current) return;
    setChanges({
      loadingDiff: false,
      diffText: diff.status === 'fulfilled' ? diff.value : '无法读取变更，请检查工作区后刷新。',
      mergePreflight: preflight.status === 'fulfilled' ? preflight.value : {
        ok: false, clean: false, conflictingFiles: [], message: '无法完成合并预检，请刷新重试。',
      },
    });
  }, []);

  useLayoutEffect(() => {
    if (!enabled) return;
    void refreshDiff();
    window.addEventListener('focus', refreshDiff);
    return () => {
      sequence.current++;
      window.removeEventListener('focus', refreshDiff);
    };
  }, [enabled, requirement.id, requirement.worktreePath, requirement.branchName, requirement.updatedAt, refreshDiff]);

  return { ...changes, refreshDiff };
}

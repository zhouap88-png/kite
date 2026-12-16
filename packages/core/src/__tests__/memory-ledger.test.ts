import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import {
  appendProjectMemory,
  listProjectMemoryHeaders,
  loadProjectMemory,
} from '../runtime/skills-memory.js';

const seedLedger = (root: string, count: number) => {
  for (let i = 1; i <= count; i++) {
    appendProjectMemory(root, {
      title: `LESSON-${String(i).padStart(2, '0')} 经验标题`,
      detail: 'x'.repeat(300),
      author: 'probe',
    });
  }
};

// Distinct, non-overlapping subject per lesson, so a recall query matches exactly one entry.
const DISTINCT_SUBJECTS = [
  '缓存雪崩',
  '索引失效',
  '连接泄漏',
  '死锁',
  '内存溢出',
  '消息乱序',
  '时钟漂移',
  '配额超限',
  '证书过期',
  '配置漂移',
  '慢查询',
  '重试风暴',
];

const seedDistinctLedger = (root: string, count: number) => {
  for (let i = 1; i <= count; i++) {
    appendProjectMemory(root, {
      title: `LESSON-${String(i).padStart(2, '0')} ${DISTINCT_SUBJECTS[i - 1]}`,
      detail: 'x'.repeat(300),
      author: 'probe',
    });
  }
};

describe('W-03 experience ledger truncation', () => {
  it('returns the whole ledger untouched while it fits the budget', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ledger-small-'));
    appendProjectMemory(root, { title: 'A 短经验', detail: '细节', author: 'probe' });
    const loaded = loadProjectMemory(root);
    expect(loaded).toContain('A 短经验');
    expect(loaded).not.toContain('已省略');
  });

  it('never injects a fragment that starts in the middle of a line', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ledger-frag-'));
    seedLedger(root, 12);
    const loaded = loadProjectMemory(root);
    expect(loaded.length).toBeGreaterThan(0);
    const firstEntryLine = loaded.split('\n').find((line) => line.startsWith('## '));
    expect(firstEntryLine, 'truncated ledger must start at a whole entry').toBeDefined();
    expect(loaded.split('\n')[0]).not.toMatch(/^x+$/);
  });

  it('tells the agent that older entries were omitted', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ledger-note-'));
    seedLedger(root, 12);
    expect(loadProjectMemory(root)).toContain('已省略');
  });

  it('keeps every entry visible to header scanning regardless of the prompt budget', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ledger-headers-'));
    seedLedger(root, 12);
    const headers = listProjectMemoryHeaders(root);
    expect(headers).toHaveLength(12);
    expect(headers[0]).toContain('LESSON-01');
    expect(headers[11]).toContain('LESSON-12');
  });

  it('recalls an old lesson that no longer fits the injected prompt window', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ledger-recall-'));
    seedDistinctLedger(root, 12);
    // The oldest entry is the one dropped from the 4000-char injection window.
    expect(loadProjectMemory(root)).not.toContain('LESSON-01');

    const db = await RelayDatabase.open(null);
    try {
      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'ledger-repo', repoPath: root });
      const hits = orch.recallRelatedHistory(ws, 'REQ-NEW', '排查 缓存雪崩 相关问题', '');
      expect(hits.some((h) => h.includes('LESSON-01'))).toBe(true);
    } finally {
      db.close();
    }
  });

  it('prefers the newest lessons when many entries share keywords', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ledger-recent-'));
    seedLedger(root, 12); // every header shares the "经验标题" keywords
    const db = await RelayDatabase.open(null);
    try {
      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'ledger-repo', repoPath: root });
      const hits = orch.recallRelatedHistory(ws, 'REQ-NEW', '经验标题', '');
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0]).toContain('LESSON-12');
    } finally {
      db.close();
    }
  });
});

describe('W-08 experience recall ranks by relevance', () => {
  // Every header carries the generic word "经验标题"; only the oldest one carries the subject the
  // query is actually about. Newest-first alone would hand all 5 slots to LESSON-12..08.
  const seedGenericLedger = (root: string) => {
    for (let i = 1; i <= 12; i++) {
      appendProjectMemory(root, {
        title: `LESSON-${String(i).padStart(2, '0')} 经验标题${i === 1 ? ' 缓存雪崩' : ''}`,
        detail: 'x'.repeat(300),
        author: 'probe',
      });
    }
  };

  it('puts the precise subject match first even when it is the oldest entry', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ledger-rank-'));
    seedGenericLedger(root);
    const db = await RelayDatabase.open(null);
    try {
      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'ledger-repo', repoPath: root });
      const hits = orch.recallRelatedHistory(ws, 'REQ-NEW', '排查 经验标题 缓存雪崩', '');

      expect(hits).toHaveLength(5);
      expect(hits[0]).toContain('LESSON-01');
    } finally {
      db.close();
    }
  });

  it('still falls back to newest-first when every entry scores the same', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ledger-tie-'));
    seedGenericLedger(root);
    const db = await RelayDatabase.open(null);
    try {
      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'ledger-repo', repoPath: root });
      const hits = orch.recallRelatedHistory(ws, 'REQ-NEW', '经验标题', '');

      expect(hits[0]).toContain('LESSON-12');
    } finally {
      db.close();
    }
  });

  it('keeps returning everything when the query has no usable tokens', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ledger-notoken-'));
    seedGenericLedger(root);
    const db = await RelayDatabase.open(null);
    try {
      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'ledger-repo', repoPath: root });
      const hits = orch.recallRelatedHistory(ws, 'REQ-NEW', '', '');

      expect(hits).toHaveLength(5);
      expect(hits[0]).toContain('LESSON-12');
    } finally {
      db.close();
    }
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { compileRunContext } from '../runtime/context-compiler.js';
import { buildCoreMessagesForContext } from '../runtime/native-runtime.js';
import { readImageAttachments, sanitizeImageAttachments } from '../state-machine/relay-rules.js';

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('U-04 multimodal image attachments & vision CoreMessage builder', () => {
  it('sanitizes valid data:image/* attachments and strips unsafe URLs', () => {
    const cleaned = sanitizeImageAttachments([
      { name: 'shot.png', mimeType: 'image/png', dataUrl: TINY_PNG },
      {
        name: 'xss.png',
        mimeType: 'image/png',
        dataUrl: 'javascript:alert(1)',
      },
      {
        name: 'fake.png',
        mimeType: 'image/png',
        dataUrl: 'data:text/html;base64,PHNjcmlwdD4=',
      },
    ]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0]?.name).toBe('shot.png');
    expect(readImageAttachments({ attachments: cleaned })).toHaveLength(1);
  });

  it('persists image attachments via sendHumanMessage, preserves dialogue budget, and builds AI SDK image parts', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u04-vision-'));
    tempDirs.push(dir);
    const db = await RelayDatabase.open(path.join(dir, 'test.sqlite'));
    const orch = new RelayOrchestrator(db);
    const ws = await orch.createWorkspace({ name: 'VisionRepo', repoPath: dir });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '修复按钮对齐问题',
      workflowTier: 'lite',
      initialPrompt: '先看第一条历史说明',
      autoStartClarify: false,
    });

    // Simulate a ~40KB base64 PNG that would exceed 14k text budget if raw base64 chars were counted
    const paddedPng = `${TINY_PNG}${'A'.repeat(40_000)}`;
    const msg = await orch.sendHumanMessage({
      requirementId: req.id,
      content: '',
      attachments: [{ name: 'clipboard.png', mimeType: 'image/png', dataUrl: paddedPng }],
    });

    expect(msg.content).toContain('截图');
    expect(readImageAttachments(msg.payload)).toHaveLength(1);

    const detail = orch.getRequirementDetail(req.id);
    const actorsById = new Map(detail.actors.map((a) => [a.id, a]));
    const devActor = detail.actors.find((a) => a.id === 'actor_dev')!;
    const compiled = compileRunContext({
      requirement: detail.requirement,
      workspace: ws,
      actor: devActor,
      latestSpec: detail.specs[0] ?? null,
      allMessages: detail.messages,
      actorsById,
      worktreeStatusSummary: 'clean',
      settings: orch.getSettings(),
    });

    // Earlier message must NOT be evicted by the 40KB base64 image payload!
    expect(compiled.recentMessages.some((m) => m.content.includes('先看第一条历史说明'))).toBe(true);

    const coreMsgs = buildCoreMessagesForContext(compiled);
    const lastMsg = coreMsgs[coreMsgs.length - 1]!;
    expect(lastMsg.role).toBe('user');
    expect(Array.isArray(lastMsg.content)).toBe(true);
    const parts = lastMsg.content as Array<{ type: string; image?: unknown }>;
    expect(parts.some((p) => p.type === 'text')).toBe(true);
    expect(parts.some((p) => p.type === 'image')).toBe(true);

    await orch.interruptAllRunsAndWait();
    db.close();
  });
});

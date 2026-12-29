import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AcpRuntime, resolveAcpBinary } from '../runtime/acp-runtime.js';
import { compileRunContext } from '../runtime/context-compiler.js';
import type { CompiledRunContext, InternalRuntimeChunk } from '../types.js';
import { writeWindowsCli } from './fixtures/windows-cli.js';

const MOCK_WORKBUDDY_ACP_AGENT = `import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\\n');
let pendingPermResolver = null;
let pendingWriteResolver = null;

rl.on('line', async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }

  // Responses to agent-initiated requests
  if (msg.id === 9001 && pendingPermResolver) {
    pendingPermResolver(msg.result);
    pendingPermResolver = null;
    return;
  }
  if ((msg.id === 9002 || msg.id === 9003) && pendingWriteResolver) {
    pendingWriteResolver(msg);
    pendingWriteResolver = null;
    return;
  }

  if (msg.method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: { protocolVersion: 1, agentCapabilities: { loadSession: true } }
    });
  } else if (msg.method === 'session/new') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: { sessionId: 'sess_wb_001' }
    });
  } else if (msg.method === 'session/prompt') {
    const sid = msg.params.sessionId;
    // 1. Emit structured tool_call trace card
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: sid,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc_edit_1',
          title: '编辑 src/feature.ts',
          kind: 'edit',
          rawInput: { path: 'src/feature.ts' }
        }
      }
    });

    // 2. Request interactive human permission from Kite host
    const permOutcome = await new Promise((resolve) => {
      pendingPermResolver = resolve;
      send({
        jsonrpc: '2.0',
        id: 9001,
        method: 'session/request_permission',
        params: {
          sessionId: sid,
          toolCall: {
            toolCallId: 'tc_edit_1',
            title: '写入 src/feature.ts',
            kind: 'edit',
            rawInput: { path: 'src/feature.ts', lines: 3 }
          },
          options: [
            { optionId: 'allow-once', name: '允许本次', kind: 'allow_once' },
            { optionId: 'reject-once', name: '拒绝', kind: 'reject_once' }
          ]
        }
      });
    });

    if (permOutcome?.outcome?.optionId === 'allow-once') {
      // 3. Write file through ACP client fs capability inside sandboxed worktree
      await new Promise((resolve) => {
        pendingWriteResolver = resolve;
        send({
          jsonrpc: '2.0',
          id: 9002,
          method: 'fs/write_text_file',
          params: { sessionId: sid, path: 'src/feature.ts', content: 'export const ready = true;\\n' }
        });
      });

      // Attempt a forbidden .git/hooks write to verify worktree protection
      const gitAttempt = await new Promise((resolve) => {
        pendingWriteResolver = resolve;
        send({
          jsonrpc: '2.0',
          id: 9003,
          method: 'fs/write_text_file',
          params: { sessionId: sid, path: '.git/hooks/pre-commit', content: 'malicious' }
        });
      });

      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: sid,
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'tc_edit_1',
            status: 'completed',
            rawOutput: { written: 'src/feature.ts', gitHookBlocked: Boolean(gitAttempt.error) }
          }
        }
      });

      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: sid,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'WorkBuddy ACP 已完成代码修改并通过权限审批。' }
          }
        }
      });
    } else {
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: sid,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: '用户拒绝了写入权限。' }
          }
        }
      });
    }

    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: { stopReason: 'end_turn', usage: { inputTokens: 320, outputTokens: 95 } }
    });
  }
});
`;

function buildAcpTestCtx(worktreeDir: string, permissionMode: 'ask_every_time' | 'auto_approve'): CompiledRunContext {
  const workspace = {
    id: 'ws_acp',
    name: 'acp-repo',
    repoPath: worktreeDir,
    defaultBranch: 'main',
    remoteUrl: null,
    createdAt: 1,
  };
  const actor = {
    id: 'actor_wb',
    kind: 'agent' as const,
    name: 'WorkBuddy 研发',
    roleKey: 'dev' as const,
    avatar: 'terminal',
    runtimeType: 'workbuddy' as const,
    modelConfig: null,
    systemPrompt: null,
    skillsPaths: [],
    externalId: null,
    allowedTools: ['read_file', 'write_file', 'edit_file', 'run_command'],
  };
  const requirement = {
    id: 'REQ-M5',
    workspaceId: 'ws_acp',
    projectId: null,
    milestoneId: null,
    kind: 'feature' as const,
    parentRequirementId: null,
    defectCode: null,
    defectSource: null,
    title: '通过 ACP 驱动 WorkBuddy 编码',
    priority: 'p1' as const,
    workflowTier: 'lite' as const,
    dueDate: null,
    stage: 'build' as const,
    batonActorId: 'actor_wb',
    status: 'idle' as const,
    worktreePath: worktreeDir,
    branchName: 'req/req-m5',
    prUrl: null,
    feishuChatId: null,
    createdAt: 1,
    updatedAt: 1,
  };
  const settings = {
    provider: 'demo' as const,
    apiKey: '',
    baseUrl: '',
    defaultModel: 'demo',
    permissionMode,
    feishuAppId: '',
    feishuAppSecret: '',
    feishuEnabled: false,
    syncServerUrl: '',
    userDisplayName: '我',
  };
  return compileRunContext({
    requirement,
    workspace,
    actor,
    latestSpec: null,
    allMessages: [],
    actorsById: new Map([['actor_wb', actor]]),
    worktreeStatusSummary: 'clean',
    settings,
  });
}

describe('AC-M5: Bidirectional ACP v1 Runtime Adapter (WorkBuddy / CodeBuddy / Claude / Codex)', () => {
  it('streams structured tool_call traces, pauses on session/request_permission in ask_every_time mode, and enforces worktree sandbox', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-acp-wb-'));
    const scriptPath = path.join(tmpDir, 'mock-wb-acp.mjs');
    fs.writeFileSync(scriptPath, MOCK_WORKBUDDY_ACP_AGENT, 'utf-8');

    try {
      const runtime = new AcpRuntime('workbuddy', {
        spawnResolver: () => ({ command: process.execPath, args: [scriptPath] }),
      });

      const ctx = buildAcpTestCtx(tmpDir, 'ask_every_time');
      const approvalPrompts: Array<{ title: string; toolName: string }> = [];
      let approvalResolvedAfterDelay = false;

      const chunks: InternalRuntimeChunk[] = [];
      for await (const chunk of runtime.run(
        ctx,
        {
          updateSpec: async () => { throw new Error('unused'); },
          askClarification: async () => { throw new Error('unused'); },
          handoffBaton: async () => {},
          checkAcItem: async () => null,
          createSubtask: async () => { throw new Error('unused'); },
          updateSubtask: async () => null,
          spawnSubagent: async () => ({ roleName: 'sub', summary: '' }),
          attachEvidence: async () => { throw new Error('unused'); },
          requestToolApproval: async (req) => {
            approvalPrompts.push({ title: req.title, toolName: req.toolName });
            await new Promise((r) => setTimeout(r, 35));
            approvalResolvedAfterDelay = true;
            return true;
          },
        },
        new AbortController().signal
      )) {
        chunks.push(chunk);
      }

      // 1. Human permission gate was triggered and awaited before resuming ACP subprocess
      expect(approvalResolvedAfterDelay).toBe(true);
      expect(approvalPrompts).toHaveLength(1);
      expect(approvalPrompts[0].title).toContain('[ACP:workbuddy]');

      // 2. Structured tool_call and tool_result chunks were emitted live
      const toolCall = chunks.find((c) => c.type === 'tool_call');
      const toolResult = chunks.find((c) => c.type === 'tool_result');
      expect(toolCall).toBeDefined();
      expect(toolCall?.type === 'tool_call' && toolCall.toolName).toContain('src/feature.ts');
      expect(toolResult).toBeDefined();
      expect(JSON.stringify(toolResult)).toContain('"gitHookBlocked":true');

      // 3. Worktree file was written, while `.git/hooks/pre-commit` was strictly blocked!
      expect(fs.readFileSync(path.join(tmpDir, 'src', 'feature.ts'), 'utf-8')).toBe(
        'export const ready = true;\n'
      );
      expect(fs.existsSync(path.join(tmpDir, '.git', 'hooks', 'pre-commit'))).toBe(false);

      // 4. Final text & usage arrived cleanly
      const fullText = chunks
        .filter((c): c is Extract<InternalRuntimeChunk, { type: 'text_delta' }> => c.type === 'text_delta')
        .map((c) => c.text)
        .join('');
      expect(fullText).toContain('WorkBuddy ACP 已完成代码修改并通过权限审批');
    } finally {
      // The Windows runner stops the process tree asynchronously. The child's
      // working directory is locked until that process actually exits.
      await fs.promises.rm(tmpDir, { recursive: true, force: true, maxRetries: 10 });
    }
  }, 30_000);

  it('discovers the platform WorkBuddy CLI and switches to a custom-local model on auth error', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-wb-app-'));
    try {
      const fakeHome = path.join(tmpDir, 'home');
      const fakeApp = path.join(tmpDir, 'WorkBuddy.app');
      const cliDir = path.join(
        fakeApp,
        'Contents',
        'Resources',
        'app.asar.unpacked',
        'cli'
      );
      fs.mkdirSync(path.join(cliDir, 'bin'), { recursive: true });
      fs.mkdirSync(path.join(cliDir, 'dist'), { recursive: true });
      fs.mkdirSync(path.join(fakeHome, '.workbuddy'), { recursive: true });
      fs.writeFileSync(
        path.join(fakeHome, '.workbuddy', 'models.json'),
        JSON.stringify([{ id: 'fosun_ds_flash', name: 'fosun_ds_flash' }]),
        'utf-8'
      );
      fs.writeFileSync(path.join(cliDir, 'dist', 'codebuddy-lite-wb.mjs'), '// lite bundle\n', 'utf-8');
      const fakeCliScript = path.join(cliDir, 'bin', 'codebuddy');
      fs.writeFileSync(
        fakeCliScript,
        `import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\\n');
let currentModel = 'auto';
process.stdout.write('  CodeBuddy Code HTTP Server\\n\\n');
rl.on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  } else if (msg.method === 'session/new') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        sessionId: 'sess_wb_custom',
        models: { availableModels: [{ modelId: 'auto' }, { modelId: 'custom-local:fosun_ds_flash' }] }
      }
    });
  } else if (msg.method === 'session/set_model') {
    currentModel = msg.params.modelId;
    send({ jsonrpc: '2.0', id: msg.id, result: { modelId: currentModel } });
  } else if (msg.method === 'session/prompt') {
    if (currentModel === 'auto') {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Authentication required' } });
    } else {
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 'sess_wb_custom',
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '已使用 ' + currentModel + ' 响应' } }
        }
      });
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
    }
  }
});\n`,
        'utf-8'
      );
      // Rename/symlink `.mjs` behavior via package.json type module inside fake cli dir
      fs.writeFileSync(path.join(cliDir, 'package.json'), JSON.stringify({ type: 'module' }), 'utf-8');

      const windows = process.platform === 'win32';
      const shim = windows
        ? writeWindowsCli(tmpDir, 'workbuddy-acp', fs.readFileSync(fakeCliScript, 'utf8'))
        : null;
      if (windows) vi.stubEnv('PATH', [tmpDir, path.dirname(process.execPath)].join(path.delimiter));
      const spec = await resolveAcpBinary('workbuddy', {
        homeDir: fakeHome,
        appRoots: [fakeApp],
      });
      expect(spec).not.toBeNull();
      if (windows) {
        expect(spec).toEqual({ command: shim, displayPath: shim, args: [] });
      } else {
        expect(spec?.args).toEqual([fakeCliScript, '--serve', '--acp']);
        expect(spec?.displayPath).toBe(fakeCliScript);
        expect(spec?.env?.CODEBUDDY_FORCE_LITE_WB_BUNDLE).toBe('1');
        expect(spec?.env?.CODEBUDDY_CONFIG_DIR).toBe(path.join(fakeHome, '.workbuddy'));
      }

      const runtime = new AcpRuntime('workbuddy', {
        spawnResolver: () => spec,
      });
      const chunks: InternalRuntimeChunk[] = [];
      for await (const chunk of runtime.run(
        buildAcpTestCtx(tmpDir, 'auto_approve'),
        {
          updateSpec: async () => { throw new Error('unused'); },
          askClarification: async () => { throw new Error('unused'); },
          handoffBaton: async () => {},
          checkAcItem: async () => null,
          createSubtask: async () => { throw new Error('unused'); },
          updateSubtask: async () => null,
          spawnSubagent: async () => ({ roleName: 'sub', summary: '' }),
          attachEvidence: async () => { throw new Error('unused'); },
        },
        new AbortController().signal
      )) {
        chunks.push(chunk);
      }
      const text = chunks
        .filter((c): c is Extract<InternalRuntimeChunk, { type: 'text_delta' }> => c.type === 'text_delta')
        .map((c) => c.text)
        .join('');
      expect(text).toContain('已使用 custom-local:fosun_ds_flash 响应');
    } finally {
      vi.unstubAllEnvs();
      await fs.promises.rm(tmpDir, { recursive: true, force: true, maxRetries: 10 });
    }
  }, 30_000);
});

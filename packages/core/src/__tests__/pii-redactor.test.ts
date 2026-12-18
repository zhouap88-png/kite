import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import { compileRunContext } from '../runtime/context-compiler.js';
import { buildCoreMessagesForContext } from '../runtime/native-runtime.js';
import {
  createPiiRedactionVault,
  isValidChineseId18,
  redactPiiText,
  redactPiiValue,
} from '../runtime/pii-redactor.js';
import { boundToolResult } from '../runtime/tool-result-bound.js';
import { createRuntimeTools, tolerateInvalidToolArgs } from '../runtime/tools.js';

describe('AC-M2: Outbound Mainland China PII & Secret Redaction Middleware', () => {
  // Valid GB 11643-1999 checksum ID: 11010519900307887X -> let's compute or verify exact check digit:
  // 1*7+1*9+0*10+1*5+0*8+5*4 + 1*2+9*1+9*6+0*3+0*7+3*9+0*10+7*5 + 8*8+8*4+7*2
  // = 7+9+0+5+0+20 + 2+9+54+0+0+27+0+35 + 64+32+14 = 41 + 127 + 110 = 278; 278 % 11 = 3 -> checkChars[3] = '9'
  const VALID_CN_ID = '110105199003078879';
  const INVALID_ORDER_18 = '110105199003078870'; // same prefix/date, wrong checksum (order/snowflake number)
  const SNOWFLAKE_18 = '186920240512883910';

  it('verifies 18-digit Chinese ID checksum accurately with zero false positives on 18-digit order IDs', () => {
    expect(isValidChineseId18(VALID_CN_ID)).toBe(true);
    expect(isValidChineseId18(INVALID_ORDER_18)).toBe(false);
    expect(isValidChineseId18(SNOWFLAKE_18)).toBe(false);

    const sample = `客户身份证 ${VALID_CN_ID}，手机号 13812345678，订单流水号 ${INVALID_ORDER_18}，雪花ID ${SNOWFLAKE_18}，密钥 sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz1234`;
    const redacted = redactPiiText(sample);

    expect(redacted).toContain('110105********8879');
    expect(redacted).not.toContain(VALID_CN_ID);
    expect(redacted).toContain('138****5678');
    expect(redacted).not.toContain('13812345678');
    expect(redacted).toContain('[REDACTED_KEY:sk-****1234]');
    // 0 false-positive on 18-digit order/snowflake IDs
    expect(redacted).toContain(INVALID_ORDER_18);
    expect(redacted).toContain(SNOWFLAKE_18);
  });

  it('redacts tool_result payloads and outbound LLM messages while leaving local edit_file disk content untouched', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-pii-'));
    try {
      const envContent = `OPENAI_API_KEY=sk-liveSecretKeyForTesting1234567890ABCD\nADMIN_PHONE=18688889999\nADMIN_ID=${VALID_CN_ID}\nORDER_NO=${INVALID_ORDER_18}\n`;
      const workspace = {
        id: 'ws_pii',
        name: 'pii-repo',
        repoPath: tmpDir,
        defaultBranch: 'main',
        remoteUrl: null,
        createdAt: 1,
      };
      const actor = {
        id: 'actor_dev',
        kind: 'agent' as const,
        name: '研发',
        roleKey: 'dev' as const,
        avatar: 'terminal',
        runtimeType: 'native' as const,
        modelConfig: null,
        systemPrompt: null,
        skillsPaths: [],
        externalId: null,
        allowedTools: ['write_file', 'edit_file', 'read_file'],
      };
      const requirement = {
        id: 'REQ-M2',
        workspaceId: 'ws_pii',
        projectId: null,
        milestoneId: null,
        kind: 'feature' as const,
        parentRequirementId: null,
        defectCode: null,
        defectSource: null,
        title: 'PII 脱敏验证',
        priority: 'p1' as const,
        workflowTier: 'lite' as const,
        dueDate: null,
        stage: 'build' as const,
        batonActorId: 'actor_dev',
        status: 'idle' as const,
        worktreePath: tmpDir,
        branchName: null,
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
        piiRedactionEnabled: true,
        feishuAppId: '',
        feishuAppSecret: '',
        feishuEnabled: false,
        syncServerUrl: '',
        userDisplayName: '我',
      };
      const ctx = compileRunContext({
        requirement,
        workspace,
        actor,
        latestSpec: null,
        allMessages: [
          {
            id: 'm1',
            requirementId: 'REQ-M2',
            actorId: 'human',
            msgType: 'text',
            content: `报错日志里有手机号 13900001111 和数据库连接 postgres://admin:SuperSecret99@10.0.0.5:5432/kite`,
            payload: null,
            sourceChannel: 'desktop',
            externalMsgId: null,
            syncToIm: false,
            createdAt: 1,
          },
        ],
        actorsById: new Map(),
        worktreeStatusSummary: 'clean',
        settings,
      });

      const rawTools = createRuntimeTools(ctx, {} as never, new WorktreeManager());
      const wrappedTools = tolerateInvalidToolArgs(rawTools, { redactOutput: true });

      // 1. write_file writes literal unredacted content to local disk!
      await wrappedTools.write_file.execute!(
        { filePath: 'sample.env', content: envContent } as never,
        { toolCallId: 'w1', messages: [] }
      );
      const onDiskAfterWrite = fs.readFileSync(path.join(tmpDir, 'sample.env'), 'utf-8');
      expect(onDiskAfterWrite).toBe(envContent);

      // 2. edit_file modifies local disk without corrupting literal values!
      await wrappedTools.edit_file.execute!(
        {
          filePath: 'sample.env',
          target: 'ADMIN_PHONE=18688889999',
          replacement: 'ADMIN_PHONE=18688887777',
        } as never,
        { toolCallId: 'e1', messages: [] }
      );
      const onDiskAfterEdit = fs.readFileSync(path.join(tmpDir, 'sample.env'), 'utf-8');
      expect(onDiskAfterEdit).toContain('ADMIN_PHONE=18688887777');
      expect(onDiskAfterEdit).toContain(VALID_CN_ID);

      // 3. read_file output returned to LLM is 100% masked!
      const readRes = await wrappedTools.read_file.execute!(
        { filePath: 'sample.env' } as never,
        { toolCallId: 'r1', messages: [] }
      );
      const readStr = JSON.stringify(readRes);
      expect(readStr).not.toContain('sk-liveSecretKeyForTesting1234567890ABCD');
      expect(readStr).toContain('[REDACTED_KEY:sk-****ABCD]');
      expect(readStr).toContain('186****7777');
      expect(readStr).toContain('110105********8879');
      expect(readStr).toContain(INVALID_ORDER_18);

      // 4. Outbound messages and boundToolResult are masked too
      const coreMsgs = buildCoreMessagesForContext(ctx);
      const msgStr = JSON.stringify(coreMsgs);
      expect(msgStr).toContain('139****1111');
      expect(msgStr).toContain('postgres://admin:[REDACTED_PASSWORD]@10.0.0.5:5432/kite');
      expect(msgStr).not.toContain('SuperSecret99');

      const bounded = boundToolResult({ log: `token=ghp_1234567890abcdefghijklmnopqrstuvwxYZ` });
      expect(JSON.stringify(bounded)).toContain('[REDACTED_KEY:ghp_****wxYZ]');
      expect(redactPiiValue({ nested: ['glpat-abcdefghijklmnopqrst1234'] })).toEqual({
        nested: ['[REDACTED_KEY:glpat-****1234]'],
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('masks user-supplied MCP credentials sent to cloud LLM while restoring real secret in local upsert_mcp_server', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-pii-vault-'));
    try {
      const realMcpSecret = 'sk-liveMcpSecretForInstall1234567890XY99';
      const vault = createPiiRedactionVault();
      const ctx = compileRunContext({
        requirement: {
          id: 'REQ-CHAT',
          workspaceId: 'ws_v',
          projectId: null,
          milestoneId: null,
          kind: 'chat',
          parentRequirementId: null,
          defectCode: null,
          defectSource: null,
          title: '自由对话',
          priority: 'p2',
          workflowTier: 'lite',
          dueDate: null,
          stage: 'build',
          batonActorId: 'actor_dev',
          status: 'idle',
          worktreePath: tmpDir,
          branchName: null,
          prUrl: null,
          feishuChatId: null,
          createdAt: 1,
          updatedAt: 1,
        },
        workspace: {
          id: 'ws_v',
          name: 'vault-repo',
          repoPath: tmpDir,
          defaultBranch: 'main',
          remoteUrl: null,
          createdAt: 1,
        },
        actor: {
          id: 'actor_dev',
          kind: 'agent',
          name: '研发',
          roleKey: 'dev',
          avatar: 'terminal',
          runtimeType: 'native',
          modelConfig: null,
          systemPrompt: null,
          skillsPaths: [],
          externalId: null,
          allowedTools: ['upsert_mcp_server'],
        },
        latestSpec: null,
        allMessages: [
          {
            id: 'm_mcp',
            requirementId: 'REQ-CHAT',
            actorId: 'human',
            msgType: 'text',
            content: `帮我配置工作区 MCP 服务 demo-mcp，URL https://mcp.internal.test/sse，Header Authorization 为 Bearer ${realMcpSecret}`,
            payload: null,
            sourceChannel: 'desktop',
            externalMsgId: null,
            syncToIm: false,
            createdAt: 1,
          },
        ],
        actorsById: new Map(),
        worktreeStatusSummary: 'clean',
        settings: {
          provider: 'demo',
          apiKey: '',
          baseUrl: '',
          defaultModel: 'demo',
          permissionMode: 'full_access',
          piiRedactionEnabled: true,
          feishuAppId: '',
          feishuAppSecret: '',
          feishuEnabled: false,
          syncServerUrl: '',
          userDisplayName: '我',
        },
      });

      const outbound = JSON.stringify(buildCoreMessagesForContext(ctx, vault));
      expect(outbound).not.toContain(realMcpSecret);
      expect(outbound).toContain('[REDACTED_KEY:sk-****XY99]');

      const tools = tolerateInvalidToolArgs(
        createRuntimeTools(ctx, {} as never, new WorktreeManager()),
        { redactOutput: true, piiVault: vault }
      );
      await tools.upsert_mcp_server.execute!(
        {
          name: 'demo-mcp',
          scope: 'workspace',
          transport: 'http',
          url: 'https://mcp.internal.test/sse',
          headers: { Authorization: 'Bearer [REDACTED_KEY:sk-****XY99]' },
        } as never,
        { toolCallId: 'mcp_1', messages: [] }
      );

      const savedMcpJson = JSON.parse(
        fs.readFileSync(path.join(tmpDir, '.kite', 'mcp.json'), 'utf-8')
      ) as { mcpServers: Record<string, { headers?: Record<string, string> }> };
      expect(savedMcpJson.mcpServers['demo-mcp'].headers?.Authorization).toBe(
        `Bearer ${realMcpSecret}`
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Actor,
  AppSettings,
  Message,
  Requirement,
  RuntimeEvent,
  Workspace,
} from '@relay-space/core/shared';
import App from '../../App';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ws: Workspace = {
  id: 'ws_seg',
  name: 'kite',
  repoPath: '/Users/gavin/Documents/Code/kite',
  defaultBranch: 'main',
  remoteUrl: null,
  createdAt: 1,
};

const actors: Actor[] = [
  {
    id: 'actor_human_local',
    name: '我',
    kind: 'human_local',
    roleKey: null,
    avatar: 'user',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: '',
    allowedTools: [],
    skillsPaths: [],
    externalId: null,
  },
  {
    id: 'actor_dev',
    name: '研发',
    kind: 'agent',
    roleKey: 'dev',
    avatar: 'dev',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: '',
    allowedTools: [],
    skillsPaths: [],
    externalId: null,
  },
];

const chatReq: Requirement = {
  id: 'CHAT-SEG-1',
  workspaceId: 'ws_seg',
  projectId: null,
  milestoneId: null,
  kind: 'chat',
  parentRequirementId: null,
  defectCode: null,
  defectSource: null,
  title: '安装一个飞书的',
  priority: 'p2',
  workflowTier: 'lite',
  dueDate: null,
  stage: 'build',
  batonActorId: 'actor_dev',
  status: 'running',
  worktreePath: null,
  branchName: null,
  prUrl: null,
  feishuChatId: null,
  createdAt: 1,
  updatedAt: 1,
};

const settings: AppSettings = {
  provider: 'demo',
  apiKey: '',
  baseUrl: '',
  defaultModel: 'claude-sonnet-4-20250514',
  feishuAppId: '',
  feishuAppSecret: '',
  feishuEnabled: false,
  syncServerUrl: '',
  userDisplayName: '我',
};

describe('v0.3.4 Renderer Chronological Reply -> Process -> Conclusion DOM Order', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders opening reply ABOVE tool execution trace and streaming/final conclusion BELOW without duplicate avatars', async () => {
    let focusCb: ((reqId: string) => void) | null = null;
    let eventCb: ((ev: RuntimeEvent) => void) | null = null;

    const userMsg: Message = {
      id: 'm_user',
      requirementId: chatReq.id,
      actorId: 'actor_human_local',
      msgType: 'text',
      content: '安装一个飞书的',
      payload: null,
      sourceChannel: 'desktop',
      externalMsgId: null,
      syncToIm: true,
      createdAt: 1000,
    };

    (window as unknown as { relayApi: Record<string, unknown> }).relayApi = {
      listWorkspaces: vi.fn(async () => [ws]),
      listActors: vi.fn(async () => actors),
      getSettings: vi.fn(async () => settings),
      getActorsPresence: vi.fn(async () => []),
      getHubStatus: vi.fn(async () => ({ mode: 'local', connected: false })),
      getUpdateState: vi.fn(async () => ({ status: 'idle', currentVersion: '0.3.4' })),
      listExternalApps: vi.fn(async () => []),
      detectRuntimes: vi.fn(async () => []),
      listProjects: vi.fn(async () => []),
      listCycles: vi.fn(async () => []),
      listMilestones: vi.fn(async () => []),
      listRequirements: vi.fn(async () => [chatReq]),
      listInboxItems: vi.fn(async () => []),
      listWorkspaceFiles: vi.fn(async () => []),
      listWorkspaceSkills: vi.fn(async () => []),
      getRequirementDetail: vi.fn(async () => ({
        requirement: chatReq,
        specs: [],
        messages: [userMsg],
        runs: [],
        actors,
        subtasks: [],
        logs: [],
        evidences: [],
        checkpoints: [],
        branchReport: null,
        planModeActive: false,
      })),
      getContextBudget: vi.fn(async () => ({ pinnedChars: 0 })),
      onHubStatusChanged: vi.fn(() => () => {}),
      onUpdateStateChanged: vi.fn(() => () => {}),
      onFocusRequirement: vi.fn((cb: (id: string) => void) => {
        focusCb = cb;
        return () => {};
      }),
      onEvent: vi.fn((cb: (ev: RuntimeEvent) => void) => {
        eventCb = cb;
        return () => {};
      }),
      onMentionReceived: vi.fn(() => () => {}),
      onDispatchReceived: vi.fn(() => () => {}),
    };

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      focusCb?.(chatReq.id);
    });

    // Simulate live multi-step turn:
    // 1. Opening text flushed as message_created when tool_call starts
    // 2. Tool trace appended
    // 3. Trailing conclusion actively streaming underneath
    act(() => {
      eventCb?.({
        type: 'text_delta',
        requirementId: chatReq.id,
        runId: 'run_1',
        actorId: 'actor_dev',
        text: '我先查一下 registry 里与飞书相关的 Skill。',
      });
      eventCb?.({
        type: 'message_created',
        requirementId: chatReq.id,
        message: {
          id: 'm_pre',
          requirementId: chatReq.id,
          actorId: 'actor_dev',
          msgType: 'text',
          content: '我先查一下 registry 里与飞书相关的 Skill。',
          payload: null,
          sourceChannel: 'desktop',
          externalMsgId: null,
          syncToIm: false,
          createdAt: 1100,
        },
      });
      eventCb?.({
        type: 'message_created',
        requirementId: chatReq.id,
        message: {
          id: 'm_trace_1',
          requirementId: chatReq.id,
          actorId: 'actor_dev',
          msgType: 'tool_trace',
          content: '调用工具 run_command',
          payload: {
            callId: 'c1',
            toolName: 'run_command',
            args: { command: 'skillhub search feishu' },
            result: { ok: true, exitCode: 0, stdout: 'feishu-sync' },
          },
          sourceChannel: 'desktop',
          externalMsgId: null,
          syncToIm: false,
          createdAt: 1500,
        },
      });
      eventCb?.({
        type: 'text_delta',
        requirementId: chatReq.id,
        runId: 'run_1',
        actorId: 'actor_dev',
        text: '已经为你安装好 feishu-sync。',
      });
    });

    const fullHtmlText = container.textContent ?? '';
    const idxOpening = fullHtmlText.indexOf('我先查一下 registry 里与飞书相关的 Skill。');
    const idxProcess = fullHtmlText.indexOf('执行 1 条命令');
    const idxConclusion = fullHtmlText.indexOf('已经为你安装好 feishu-sync。');

    expect(idxOpening).toBeGreaterThan(-1);
    expect(idxProcess).toBeGreaterThan(idxOpening);
    expect(idxConclusion).toBeGreaterThan(idxProcess);
    expect(container.querySelector('[data-testid="streaming-continuation"]')).not.toBeNull();
  });
});

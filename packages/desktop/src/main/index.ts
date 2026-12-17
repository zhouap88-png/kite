import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, Notification, shell } from 'electron';
import {
  createMcpClient,
  loadWorkspaceMcpConfigs,
  loadWorkspaceSkills,
  NativeRuntime,
  RelayDatabase,
  RelayOrchestrator,
  resolveSafePath,
  WorktreeManager,
  type AcItem,
  type Actor,
  type AppSettings,
  type CompiledRunContext,
  type HubConnectionStatus,
  type RuntimeEvent,
  type TaskDispatchEnvelope,
  type TwinMessagePayload,
} from '@relay-space/core';
import { DesktopHubClient } from './hub-client';
import { KiteUpdater, type UpdateState } from './updater';

let mainWindow: BrowserWindow | null = null;
let orchestrator: RelayOrchestrator | null = null;

const updater = new KiteUpdater((state: UpdateState) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('relay:updateState', state);
  }
});

async function executeDispatchedTaskLocally(
  envelope: TaskDispatchEnvelope
): Promise<{ ok: boolean; message?: string; error?: string }> {
  if (!hubClient.isActive()) {
    return { ok: false, error: '当前未连接到企业中台' };
  }
  const localOrch = await initOrchestrator();
  const localSettings = localOrch.getSettings();
  const localWs = localOrch.listWorkspaces()[0];
  const localRepoPath = localWs?.repoPath ?? process.cwd();
  const hostname = os.hostname();

  const twinPayload: TwinMessagePayload = {
    isTwin: true,
    twinOwnerName: envelope.targetActorName,
    twinMode: envelope.twinMode,
    twinIntent: envelope.intent,
    suggestedWorkflow: envelope.suggestedWorkflow,
    intentReason: envelope.intentReason,
    executedOnHost: hostname,
  };

  const activeProfile = localSettings.activeModelProfileId
    ? (localSettings.modelProfiles ?? []).find((p) => p.id === localSettings.activeModelProfileId)
    : undefined;
  const activeProvider = activeProfile?.provider ?? localSettings.provider;
  const activeApiKey = activeProfile?.apiKey || localSettings.apiKey;

  let updatedSpecMd: string | undefined;
  let updatedAcChecklist: AcItem[] | undefined;
  let changeSummary: string | undefined;
  let finalText = '';

  if (activeProvider !== 'demo' && activeApiKey) {
    const isCodeWorkflow = envelope.suggestedWorkflow === 'code_build';
    const localTwinActor: Actor = {
      id: envelope.targetActorId,
      name: `${envelope.targetActorName} · 本机分身`,
      kind: 'agent',
      roleKey: isCodeWorkflow ? 'dev' : 'clarifier',
      avatar: envelope.targetActorName.slice(0, 2),
      runtimeType: 'native',
      modelConfig: null,
      skillsPaths: [],
      externalId: null,
      allowedTools: isCodeWorkflow
        ? ['list_dir', 'read_file', 'grep_search', 'write_file', 'edit_file', 'run_command', 'git_diff']
        : ['list_dir', 'read_file', 'grep_search', 'update_spec'],
      systemPrompt: [
        `你是「${envelope.targetActorName}」（岗位：${envelope.targetRoleTitle}）运行在本机（${hostname}，仓库：${localRepoPath}）的专属 AI 分身。`,
        envelope.twinPrompt ? `本人定制指令：${envelope.twinPrompt}` : '',
        `同事「${envelope.fromActorName}」在需求 ${envelope.requirementId}「${envelope.requirementTitle}」中向你移交了任务。`,
        `触发指令：${envelope.triggerText}`,
        isCodeWorkflow
          ? '请先在本地仓库检查相关代码，按 Living Spec 与 AC 实施修改并运行验证命令，最后用简洁中文汇报改动文件、验证结果与下一步建议。'
          : '请结合本地仓库现状，调用 update_spec 或直接输出结构化的需求规格草案与可验收 AC 清单。',
      ]
        .filter(Boolean)
        .join('\n'),
    };

    const now = Date.now();
    const ctx: CompiledRunContext = {
      requirement: {
        id: envelope.requirementId,
        workspaceId: localWs?.id ?? 'ws_local',
        projectId: null,
        milestoneId: null,
        kind: 'feature',
        parentRequirementId: null,
        defectCode: null,
        defectSource: null,
        title: envelope.requirementTitle,
        priority: 'p1',
        workflowTier: 'full',
        dueDate: null,
        stage: envelope.stage,
        batonActorId: envelope.targetActorId,
        status: 'running',
        worktreePath: localRepoPath,
        branchName: null,
        prUrl: null,
        feishuChatId: null,
        createdAt: now,
        updatedAt: now,
      },
      workspace: localWs ?? {
        id: 'ws_local',
        name: path.basename(localRepoPath),
        repoPath: localRepoPath,
        defaultBranch: 'main',
        createdAt: now,
      },
      actor: localTwinActor,
      latestSpec: envelope.specMd
        ? {
            id: 'spec_envelope',
            requirementId: envelope.requirementId,
            version: 1,
            contentMd: envelope.specMd,
            acChecklist: envelope.acChecklist,
            isLocked: false,
            authorActorId: envelope.targetActorId,
            changeSummary: 'Synced from Hub',
            createdAt: now,
          }
        : null,
      lastHandoff: null,
      recentMessages: envelope.recentDialogue.map((m) => ({
        actorName: m.actorName,
        actorKind: 'human_feishu',
        msgType: 'text',
        content: m.content,
        payload: null,
      })),
      worktreeStatusSummary: `Local Runner (${hostname}): ${localRepoPath}`,
      settings: localSettings,
    };

    const runtime = new NativeRuntime(new WorktreeManager());
    const controller = new AbortController();
    const chunks: string[] = [];
    try {
      for await (const chunk of runtime.run(
        ctx,
        {
          updateSpec: async (specInput) => {
            updatedSpecMd = specInput.contentMd;
            updatedAcChecklist = specInput.acChecklist;
            changeSummary = specInput.changeSummary;
            return {
              id: 'spec_local',
              requirementId: envelope.requirementId,
              version: 2,
              contentMd: specInput.contentMd,
              acChecklist: specInput.acChecklist,
              isLocked: false,
              authorActorId: envelope.targetActorId,
              changeSummary: specInput.changeSummary,
              createdAt: Date.now(),
            };
          },
          askClarification: async () => {
            throw new Error('Local runner dispatch does not emit clarification cards');
          },
          handoffBaton: async () => ({ ok: true }),
          checkAcItem: async () => null,
          createSubtask: async () => {
            throw new Error('unused');
          },
          updateSubtask: async () => null,
          spawnSubagent: async () => ({ roleName: 'sub', summary: '' }),
          attachEvidence: async () => {
            throw new Error('unused');
          },
        },
        controller.signal
      )) {
        if (chunk.type === 'text_delta') {
          chunks.push(chunk.text);
        }
      }
      finalText = chunks.join('').trim();
    } catch (err) {
      finalText = `本机分身（${hostname}）执行模型调用失败：${err instanceof Error ? err.message : String(err)}`;
    }
  }

  if (!finalText) {
    const workflowLabel =
      envelope.suggestedWorkflow === 'code_build' ? '研发编码 (Dev)' : '需求方案起草 (Spec)';
    finalText = [
      `已在 **${envelope.targetActorName}** 本机（\`${hostname}\` · 仓库 \`${path.basename(localRepoPath)}\`）接收并处理「${workflowLabel}」任务：`,
      '',
      `- **移交来源**：${envelope.fromActorName}`,
      `- **任务指令**：${envelope.triggerText.replace(/@\S+/g, '').trim()}`,
      `- **已注入上下文**：${envelope.specMd ? `Living Spec（${envelope.specMd.length} 字）+ ${envelope.acChecklist.length} 条 AC` : '最近对话上下文'}`,
      '',
      `> 💡 当前本机模型处于 Demo 模式；在「设置 → 模型管理」配置个人 API Key 后，本机分身将直接调用真实模型读写代码、运行单测并回传 Diff 与证据。`,
    ].join('\n');
  }

  await hubClient.request(
    'POST',
    `/api/requirements/${encodeURIComponent(envelope.requirementId)}/runner-result`,
    {
      content: finalText,
      twinPayload,
      ...(updatedSpecMd ? { updatedSpecMd, updatedAcChecklist, changeSummary } : {}),
    }
  );
  return { ok: true, message: finalText };
}

function dispatchRuntimeEvent(event: RuntimeEvent, fromHub = false): void {
  if (event.type === 'task_dispatch' && fromHub) {
    const myActorId = hubClient.getCurrentActorId();
    if (myActorId && event.envelope.targetActorId === myActorId) {
      if (process.platform === 'darwin') {
        app.dock?.bounce('informational');
      }
      shell.beep();
      if (event.envelope.twinMode === 'autopilot') {
        void executeDispatchedTaskLocally(event.envelope);
      }
    }
  }
  if (event.type === 'human_mentioned') {
    const myActorId = hubClient.getCurrentActorId();
    // In Hub mode, notify when YOU are mentioned (or if no actor filter applies locally)
    const shouldNotify = !fromHub || !myActorId || event.targetActor.id === myActorId;
    if (shouldNotify) {
      if (process.platform === 'darwin') {
        app.dock?.bounce('informational');
      }
      shell.beep();
      if (Notification.isSupported()) {
        const notif = new Notification({
          title: `Kite · ${event.targetActor.name} 被 @ 提及`,
          subtitle: `${event.requirementId} ${event.requirementTitle}`,
          body: event.isOnline ? event.previewText : `（当前离线）${event.previewText}`,
        });
        notif.on('click', () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.show();
            mainWindow.focus();
            mainWindow.webContents.send('relay:focusRequirement', event.requirementId);
          }
        });
        notif.show();
      }
    }
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('relay:event', event);
  }
}

const hubClient = new DesktopHubClient({
  onEvent: (event) => dispatchRuntimeEvent(event, true),
  onStatusChange: (status: HubConnectionStatus) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('relay:hubStatus', status);
    }
  },
});

async function initOrchestrator(): Promise<RelayOrchestrator> {
  if (orchestrator) return orchestrator;
  const dbPath = path.join(os.homedir(), '.relay-space', 'relay-space.sqlite');
  const db = await RelayDatabase.open(dbPath);
  orchestrator = new RelayOrchestrator(db);

  // Ensure at least one default workspace exists on first launch for instant Demo experience
  if (orchestrator.listWorkspaces().length === 0) {
    await orchestrator.createWorkspace({
      name: 'Demo Workspace',
      repoPath: process.cwd(),
    });
  }

  orchestrator.onEvent((event: RuntimeEvent) => {
    if (!hubClient.isActive()) {
      dispatchRuntimeEvent(event, false);
    }
  });

  return orchestrator;
}

function createWindow(): void {
  nativeTheme.themeSource = 'light';
  const iconPngPath = path.join(__dirname, '../../resources/icon.png');
  const iconImage = fs.existsSync(iconPngPath) ? nativeImage.createFromPath(iconPngPath) : undefined;
  if (iconImage && !iconImage.isEmpty() && process.platform === 'darwin') {
    app.dock?.setIcon(iconImage);
  }

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    ...(iconImage ? { icon: iconImage } : {}),
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 17 },
    vibrancy: 'sidebar',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
    },
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

async function syncLocalModelToHubIfNeeded(): Promise<void> {
  if (!hubClient.isActive()) return;
  try {
    const orch = await initOrchestrator();
    const local = orch.getSettings();
    const hasLocalRealModel =
      (local.provider !== 'demo' && Boolean(local.apiKey)) ||
      Boolean(
        local.modelProfiles?.some(
          (p) => p.id === local.activeModelProfileId && p.provider !== 'demo' && p.apiKey
        )
      );
    if (!hasLocalRealModel) return;
    const hubSettings = await hubClient.request<AppSettings>('GET', '/api/settings');
    const hubHasRealModel =
      (hubSettings.provider !== 'demo' && Boolean(hubSettings.apiKey)) ||
      Boolean(
        hubSettings.modelProfiles?.some(
          (p) => p.id === hubSettings.activeModelProfileId && p.provider !== 'demo' && p.apiKey
        )
      );
    if (!hubHasRealModel) {
      await hubClient.request('PATCH', '/api/settings', {
        provider: local.provider,
        apiKey: local.apiKey,
        baseUrl: local.baseUrl,
        defaultModel: local.defaultModel,
        modelProfiles: local.modelProfiles,
        activeModelProfileId: local.activeModelProfileId,
        permissionMode: local.permissionMode,
      });
    }
  } catch {
    // non-fatal
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('relay:getSettings', async () => {
    const orch = await initOrchestrator();
    return orch.getSettings();
  });

  ipcMain.handle('relay:saveSettings', async (_e, patch: Partial<AppSettings>) => {
    const orch = await initOrchestrator();
    const saved = orch.saveSettings(patch);
    if (hubClient.isActive()) {
      void hubClient
        .request('PATCH', '/api/settings', {
          provider: saved.provider,
          apiKey: saved.apiKey,
          baseUrl: saved.baseUrl,
          defaultModel: saved.defaultModel,
          modelProfiles: saved.modelProfiles,
          activeModelProfileId: saved.activeModelProfileId,
          permissionMode: saved.permissionMode,
        })
        .catch(() => {});
    }
    return saved;
  });

  ipcMain.handle('relay:listWorkspaces', async () => {
    if (hubClient.isActive()) return hubClient.request('GET', '/api/workspaces');
    const orch = await initOrchestrator();
    return orch.listWorkspaces();
  });

  ipcMain.handle('relay:pickAndCreateWorkspace', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: '选择本地 Git 仓库目录',
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const repoPath = res.filePaths[0];
    const name = path.basename(repoPath);
    if (hubClient.isActive()) {
      return hubClient.request('POST', '/api/workspaces', { name, repoPath });
    }
    const orch = await initOrchestrator();
    return orch.createWorkspace({ name, repoPath });
  });

  ipcMain.handle('relay:listProjects', async (_e, workspaceId?: string) => {
    if (hubClient.isActive()) {
      const q = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
      return hubClient.request('GET', `/api/projects${q}`);
    }
    const orch = await initOrchestrator();
    return orch.listProjects(workspaceId);
  });

  ipcMain.handle(
    'relay:createProject',
    async (
      _e,
      input: {
        workspaceId: string;
        name: string;
        description?: string;
        targetDate?: string | null;
      }
    ) => {
      if (hubClient.isActive()) return hubClient.request('POST', '/api/projects', input);
      const orch = await initOrchestrator();
      return orch.createProject(input);
    }
  );

  ipcMain.handle('relay:listMilestones', async (_e, projectId?: string) => {
    if (hubClient.isActive()) {
      const q = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
      return hubClient.request('GET', `/api/milestones${q}`);
    }
    const orch = await initOrchestrator();
    return orch.listMilestones(projectId);
  });

  ipcMain.handle(
    'relay:createMilestone',
    async (_e, input: { projectId: string; name: string; targetDate?: string | null }) => {
      if (hubClient.isActive()) return hubClient.request('POST', '/api/milestones', input);
      const orch = await initOrchestrator();
      return orch.createMilestone(input);
    }
  );

  ipcMain.handle('relay:generateReleaseNotes', async (_e, milestoneId: string) => {
    const orch = await initOrchestrator();
    const notes = orch.generateReleaseNotes(milestoneId);
    const res = await dialog.showSaveDialog({
      title: '导出版本发版说明 (Release Notes)',
      defaultPath: `release-notes-${milestoneId}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (res.canceled || !res.filePath) return { saved: false, content: notes };
    fs.writeFileSync(res.filePath, notes, 'utf-8');
    return { saved: true, filePath: res.filePath, content: notes };
  });

  ipcMain.handle(
    'relay:createFixForwardBug',
    async (
      _e,
      input: {
        parentRequirementId: string;
        title: string;
        defectSource: 'prod' | 'qa' | 'uat' | 'user';
        reproSteps?: string;
      }
    ) => {
      const orch = await initOrchestrator();
      return orch.createFixForwardBug(input);
    }
  );

  ipcMain.handle(
    'relay:attachEvidence',
    async (
      _e,
      input: {
        requirementId: string;
        acId: string;
        kind: 'test_log' | 'api_snapshot' | 'screenshot' | 'command_output';
        title: string;
        content: string;
      }
    ) => {
      const orch = await initOrchestrator();
      return orch.attachEvidence(input);
    }
  );

  ipcMain.handle(
    'relay:restoreCheckpoint',
    async (_e, requirementId: string, checkpointId: string) => {
      const orch = await initOrchestrator();
      return orch.restoreCheckpoint(requirementId, checkpointId);
    }
  );

  ipcMain.handle('relay:generateStandupSummary', async (_e, workspaceId?: string) => {
    if (hubClient.isActive()) {
      const q = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
      return hubClient.request('GET', `/api/standup${q}`);
    }
    const orch = await initOrchestrator();
    return orch.generateStandupSummary(workspaceId);
  });

  ipcMain.handle('relay:createPullRequest', async (_e, requirementId: string) => {
    const orch = await initOrchestrator();
    return orch.createPullRequestForRequirement(requirementId);
  });

  ipcMain.handle('relay:mergeToMain', async (_e, requirementId: string) => {
    const orch = await initOrchestrator();
    return orch.mergeRequirementToMain(requirementId);
  });

  ipcMain.handle('relay:syncPrComments', async (_e, requirementId: string) => {
    const orch = await initOrchestrator();
    return orch.syncPrCommentsToRoom(requirementId);
  });

  ipcMain.handle('relay:listRequirements', async (_e, workspaceId?: string) => {
    if (hubClient.isActive()) {
      const q = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
      return hubClient.request('GET', `/api/requirements${q}`);
    }
    const orch = await initOrchestrator();
    return orch.listRequirements(workspaceId);
  });

  ipcMain.handle(
    'relay:updateRequirementMeta',
    async (
      _e,
      requirementId: string,
      patch: Partial<{
        projectId: string | null;
        title: string;
        priority: 'p0' | 'p1' | 'p2';
        dueDate: string | null;
        stage: 'clarify' | 'design' | 'build' | 'verify' | 'done' | 'archived';
      }>
    ) => {
      if (hubClient.isActive()) {
        return hubClient.request('PATCH', `/api/requirements/${encodeURIComponent(requirementId)}`, patch);
      }
      const orch = await initOrchestrator();
      return orch.updateRequirementMeta(requirementId, patch);
    }
  );

  ipcMain.handle('relay:listActors', async () => {
    if (hubClient.isActive()) return hubClient.request('GET', '/api/actors');
    const orch = await initOrchestrator();
    return orch.listActors();
  });

  ipcMain.handle('relay:detectRuntimes', async () => {
    const orch = await initOrchestrator();
    return orch.detectRuntimes();
  });

  ipcMain.handle('relay:getActorsPresence', async () => {
    if (hubClient.isActive()) return hubClient.request('GET', '/api/presence');
    const orch = await initOrchestrator();
    return orch.getActorsPresence();
  });

  ipcMain.handle(
    'relay:createActor',
    async (
      _e,
      input: {
        name: string;
        kind?: 'agent' | 'human_local' | 'human_feishu';
        avatar: string;
        systemPrompt: string;
        allowedTools: string[];
        runtimeType?: 'native' | 'claude_code' | 'codex' | 'qoder';
      }
    ) => {
      const orch = await initOrchestrator();
      return orch.createCustomAgentActor(input);
    }
  );

  ipcMain.handle(
    'relay:updateActor',
    async (
      _e,
      id: string,
      patch: Partial<{
        name: string;
        kind: 'agent' | 'human_local' | 'human_feishu';
        avatar: string;
        systemPrompt: string;
        allowedTools: string[];
        runtimeType: 'native' | 'claude_code' | 'codex' | 'qoder';
      }>
    ) => {
      const orch = await initOrchestrator();
      return orch.updateActor(id, patch);
    }
  );

  ipcMain.handle('relay:deleteActor', async (_e, id: string) => {
    const orch = await initOrchestrator();
    return orch.deleteActor(id);
  });

  ipcMain.handle(
    'relay:createRequirement',
    async (
      _e,
      input: {
        workspaceId: string;
        projectId?: string | null;
        milestoneId?: string | null;
        kind?: 'feature' | 'bug' | 'chore' | 'chat';
        title: string;
        priority?: 'p0' | 'p1' | 'p2';
        workflowTier?: 'lite' | 'full' | 'auto';
        dueDate?: string | null;
        initialPrompt?: string;
      }
    ) => {
      if (hubClient.isActive()) return hubClient.request('POST', '/api/requirements', input);
      const orch = await initOrchestrator();
      return orch.createRequirement(input);
    }
  );

  ipcMain.handle('relay:upgradeToFullWorkflow', async (_e, requirementId: string) => {
    if (hubClient.isActive()) {
      return hubClient.request(
        'POST',
        `/api/requirements/${encodeURIComponent(requirementId)}/upgrade-workflow`,
        {}
      );
    }
    const orch = await initOrchestrator();
    return orch.upgradeToFullWorkflow(requirementId);
  });

  ipcMain.handle('relay:promoteChatToRequirement', async (_e, requirementId: string) => {
    if (hubClient.isActive()) {
      return hubClient.request(
        'POST',
        `/api/requirements/${encodeURIComponent(requirementId)}/promote-chat`,
        {}
      );
    }
    const orch = await initOrchestrator();
    return orch.promoteChatToRequirement(requirementId);
  });

  ipcMain.handle('relay:rollbackWorktree', async (_e, requirementId: string) => {
    const orch = await initOrchestrator();
    return orch.rollbackRequirementWorktree(requirementId);
  });

  ipcMain.handle('relay:exportSpecMarkdown', async (_e, requirementId: string) => {
    const orch = await initOrchestrator();
    const detail = orch.getRequirementDetail(requirementId);
    const latestSpec = detail.specs[0];
    const content = latestSpec
      ? `${latestSpec.contentMd}\n\n## 验收标准 (AC)\n${latestSpec.acChecklist
          .map((ac) => `- [${ac.status === 'passed' ? 'x' : ' '}] ${ac.id}: ${ac.text}`)
          .join('\n')}\n`
      : `# ${detail.requirement.id} ${detail.requirement.title}\n`;
    const res = await dialog.showSaveDialog({
      title: '下载需求文档 (Living Spec)',
      defaultPath: `${detail.requirement.id}-spec.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    fs.writeFileSync(res.filePath, content, 'utf-8');
    return { saved: true, filePath: res.filePath };
  });

  ipcMain.handle('relay:exportDeliveryReport', async (_e, requirementId: string) => {
    const orch = await initOrchestrator();
    const report = await orch.buildDeliveryReportMarkdown(requirementId);
    const res = await dialog.showSaveDialog({
      title: '下载完整交付报告',
      defaultPath: `${requirementId}-交付报告.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    fs.writeFileSync(res.filePath, report, 'utf-8');
    return { saved: true, filePath: res.filePath };
  });

  ipcMain.handle('relay:getRequirementDetail', async (_e, requirementId: string) => {
    if (hubClient.isActive()) {
      return hubClient.request('GET', `/api/requirements/${encodeURIComponent(requirementId)}`);
    }
    const orch = await initOrchestrator();
    return orch.getRequirementDetail(requirementId);
  });

  ipcMain.handle(
    'relay:promoteMessageToAc',
    async (_e, requirementId: string, messageId: string) => {
      if (hubClient.isActive()) {
        return hubClient.request(
          'POST',
          `/api/requirements/${encodeURIComponent(requirementId)}/promote-ac`,
          { messageId }
        );
      }
      const orch = await initOrchestrator();
      return orch.promoteMessageToAc(requirementId, messageId);
    }
  );

  ipcMain.handle(
    'relay:promoteMessageToMemory',
    async (_e, requirementId: string, messageId: string) => {
      if (hubClient.isActive()) {
        return hubClient.request(
          'POST',
          `/api/requirements/${encodeURIComponent(requirementId)}/promote-memory`,
          { messageId }
        );
      }
      const orch = await initOrchestrator();
      return orch.promoteMessageToMemory(requirementId, messageId);
    }
  );

  ipcMain.handle(
    'relay:saveSpecEdit',
    async (
      _e,
      input: {
        requirementId: string;
        contentMd: string;
        acChecklist: Array<{ id: string; text: string; status: 'todo' | 'passed' | 'failed'; evidence?: string }>;
        changeSummary?: string;
      }
    ) => {
      if (hubClient.isActive()) {
        return hubClient.request(
          'POST',
          `/api/requirements/${encodeURIComponent(input.requirementId)}/spec`,
          input
        );
      }
      const orch = await initOrchestrator();
      return orch.saveHumanSpecEdit(input);
    }
  );

  ipcMain.handle(
    'relay:sendHumanMessage',
    async (_e, input: { requirementId: string; content: string }) => {
      if (hubClient.isActive()) {
        return hubClient.request(
          'POST',
          `/api/requirements/${encodeURIComponent(input.requirementId)}/messages`,
          { content: input.content }
        );
      }
      const orch = await initOrchestrator();
      return orch.sendHumanMessage(input);
    }
  );

  ipcMain.handle(
    'relay:submitClarificationAnswers',
    async (
      _e,
      input: { requirementId: string; messageId: string; answers: Record<string, string> }
    ) => {
      if (hubClient.isActive()) {
        return hubClient.request(
          'POST',
          `/api/requirements/${encodeURIComponent(input.requirementId)}/clarification`,
          { messageId: input.messageId, answers: input.answers }
        );
      }
      const orch = await initOrchestrator();
      await orch.submitClarificationAnswers(input);
      return { ok: true };
    }
  );

  ipcMain.handle(
    'relay:resolveGate',
    async (
      _e,
      input: {
        requirementId: string;
        messageId: string;
        decision: 'approved' | 'rejected';
        feedback?: string;
        nextActorId?: string;
      }
    ) => {
      if (hubClient.isActive()) {
        return hubClient.request(
          'POST',
          `/api/requirements/${encodeURIComponent(input.requirementId)}/gate`,
          {
            messageId: input.messageId,
            decision: input.decision,
            feedback: input.feedback,
            nextActorId: input.nextActorId,
          }
        );
      }
      const orch = await initOrchestrator();
      return orch.resolveGate(input);
    }
  );

  ipcMain.handle(
    'relay:resolveToolApproval',
    async (
      _e,
      input: {
        requirementId: string;
        messageId: string;
        decision: 'approved' | 'rejected';
      }
    ) => {
      if (hubClient.isActive()) {
        return hubClient.request(
          'POST',
          `/api/requirements/${encodeURIComponent(input.requirementId)}/tool-approval`,
          { messageId: input.messageId, decision: input.decision }
        );
      }
      const orch = await initOrchestrator();
      return orch.resolveToolApproval(input);
    }
  );

  ipcMain.handle('relay:interruptRun', async (_e, requirementId: string) => {
    if (hubClient.isActive()) {
      const res = await hubClient.request<{ interrupted: boolean }>(
        'POST',
        `/api/requirements/${encodeURIComponent(requirementId)}/interrupt`,
        {}
      );
      return res.interrupted;
    }
    const orch = await initOrchestrator();
    return orch.interruptRun(requirementId);
  });

  ipcMain.handle('relay:ensureWorktree', async (_e, requirementId: string) => {
    const orch = await initOrchestrator();
    return orch.ensureRequirementWorktree(requirementId);
  });

  ipcMain.handle('relay:getWorktreeDiff', async (_e, requirementId: string) => {
    const orch = await initOrchestrator();
    return orch.getWorktreeDiff(requirementId);
  });

  // ── Skills & MCP Workspace Management IPCs ──
  const resolveWorkspaceRepo = async (workspaceId: string): Promise<string> => {
    const orch = await initOrchestrator();
    const all = orch.listWorkspaces();
    const ws = all.find((w) => w.id === workspaceId) ?? all[0];
    return ws?.repoPath ?? process.cwd();
  };

  ipcMain.handle('relay:listWorkspaceSkills', async (_e, workspaceId: string) => {
    const repoPath = await resolveWorkspaceRepo(workspaceId);
    return loadWorkspaceSkills(repoPath);
  });

  ipcMain.handle(
    'relay:saveWorkspaceSkill',
    async (
      _e,
      input: {
        workspaceId: string;
        name: string;
        description: string;
        content: string;
        scope?: 'workspace' | 'global';
      }
    ) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const slug = input.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (!slug) throw new Error('技能名称不能为空');
      const baseRoot = input.scope === 'global' ? os.homedir() : repoPath;
      const target = resolveSafePath(baseRoot, path.join('.kite', 'skills', slug, 'SKILL.md'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const frontmatter = [
        '---',
        `name: ${input.name.trim()}`,
        `description: ${input.description.trim().replace(/\r?\n/g, ' ')}`,
        '---',
        '',
        input.content.trim(),
        '',
      ].join('\n');
      fs.writeFileSync(target, frontmatter, 'utf-8');
      return loadWorkspaceSkills(repoPath);
    }
  );

  ipcMain.handle(
    'relay:deleteWorkspaceSkill',
    async (_e, input: { workspaceId: string; filePath: string }) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const repoSkillsRoot = path.resolve(repoPath, '.kite', 'skills');
      const globalSkillsRoot = path.resolve(os.homedir(), '.kite', 'skills');
      const resolved = path.resolve(input.filePath);
      const inRepo = resolved.startsWith(`${repoSkillsRoot}${path.sep}`);
      const inGlobal = resolved.startsWith(`${globalSkillsRoot}${path.sep}`);
      if (!inRepo && !inGlobal) {
        throw new Error('仅支持删除 .kite/skills/ 或 ~/.kite/skills/ 下的技能文件');
      }
      const target = resolveSafePath(inGlobal ? os.homedir() : repoPath, resolved);
      if (path.basename(target).toLowerCase() === 'skill.md') {
        fs.rmSync(path.dirname(target), { recursive: true, force: true });
      } else {
        fs.rmSync(target, { force: true });
      }
      return loadWorkspaceSkills(repoPath);
    }
  );

  ipcMain.handle('relay:listWorkspaceMcpConfigs', async (_e, workspaceId: string) => {
    const repoPath = await resolveWorkspaceRepo(workspaceId);
    return loadWorkspaceMcpConfigs(repoPath);
  });

  ipcMain.handle(
    'relay:saveWorkspaceMcpServer',
    async (
      _e,
      input: {
        workspaceId: string;
        name: string;
        transport: 'stdio' | 'http';
        command?: string;
        args?: string[];
        env?: Record<string, string>;
        url?: string;
        headers?: Record<string, string>;
      }
    ) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const serverName = input.name.trim();
      if (!serverName) throw new Error('MCP 服务名称不能为空');
      const mcpPath = resolveSafePath(repoPath, path.join('.kite', 'mcp.json'));
      let existing: { mcpServers?: Record<string, unknown> } = { mcpServers: {} };
      if (fs.existsSync(mcpPath)) {
        try {
          existing = JSON.parse(fs.readFileSync(mcpPath, 'utf-8')) as {
            mcpServers?: Record<string, unknown>;
          };
        } catch {
          existing = { mcpServers: {} };
        }
      }
      const servers = { ...(existing.mcpServers ?? {}) };
      if (input.transport === 'http') {
        servers[serverName] = {
          url: (input.url ?? '').trim(),
          ...(input.headers && Object.keys(input.headers).length > 0
            ? { headers: input.headers }
            : {}),
        };
      } else {
        servers[serverName] = {
          command: (input.command ?? '').trim(),
          ...(input.args && input.args.length > 0 ? { args: input.args } : {}),
          ...(input.env && Object.keys(input.env).length > 0 ? { env: input.env } : {}),
        };
      }
      fs.mkdirSync(path.dirname(mcpPath), { recursive: true });
      fs.writeFileSync(mcpPath, `${JSON.stringify({ ...existing, mcpServers: servers }, null, 2)}\n`, 'utf-8');
      return loadWorkspaceMcpConfigs(repoPath);
    }
  );

  ipcMain.handle(
    'relay:deleteWorkspaceMcpServer',
    async (_e, input: { workspaceId: string; name: string }) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const mcpPath = resolveSafePath(repoPath, path.join('.kite', 'mcp.json'));
      if (fs.existsSync(mcpPath)) {
        const existing = JSON.parse(fs.readFileSync(mcpPath, 'utf-8')) as {
          mcpServers?: Record<string, unknown>;
        };
        if (existing.mcpServers && input.name in existing.mcpServers) {
          delete existing.mcpServers[input.name];
          fs.writeFileSync(mcpPath, `${JSON.stringify(existing, null, 2)}\n`, 'utf-8');
        }
      }
      return loadWorkspaceMcpConfigs(repoPath);
    }
  );

  ipcMain.handle(
    'relay:testMcpServer',
    async (_e, input: { workspaceId: string; name: string }) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const configs = loadWorkspaceMcpConfigs(repoPath);
      const target = configs.find((c) => c.name === input.name && c.sourceFile === '.kite/mcp.json');
      if (!target) {
        return { ok: false, tools: [], error: '仅支持测试 .kite/mcp.json 中声明的 MCP 服务' };
      }
      const client = createMcpClient(target, { cwd: repoPath, timeoutMs: 8000 });
      try {
        await client.connect();
        const tools = await client.listTools();
        return {
          ok: true,
          tools: tools.map((t) => ({ name: t.name, description: t.description ?? '' })),
        };
      } catch (err) {
        return {
          ok: false,
          tools: [],
          error: err instanceof Error ? err.message : String(err),
        };
      } finally {
        await client.close().catch(() => {});
      }
    }
  );

  ipcMain.handle('relay:getContextBudget', async (_e, requirementId: string) => {
    if (hubClient.isActive()) return null;
    const orch = await initOrchestrator();
    return orch.getLastContextBudget(requirementId);
  });

  // ── Enterprise Light Hub Auth & Connection IPCs ──
  ipcMain.handle('relay:getHubStatus', async () => hubClient.getStatus());
  ipcMain.handle('relay:hubProbe', async (_e, serverUrl: string) => hubClient.probe(serverUrl));
  ipcMain.handle(
    'relay:hubRegister',
    async (
      _e,
      input: {
        serverUrl: string;
        inviteCode?: string;
        email: string;
        name: string;
        roleTitle?: string;
        password: string;
      }
    ) => {
      const status = await hubClient.register(input);
      void syncLocalModelToHubIfNeeded();
      return status;
    }
  );
  ipcMain.handle(
    'relay:hubLogin',
    async (_e, input: { serverUrl: string; email: string; password: string }) => {
      const status = await hubClient.login(input);
      void syncLocalModelToHubIfNeeded();
      return status;
    }
  );
  ipcMain.handle(
    'relay:hubUpdateTwin',
    async (_e, input: { twinMode?: 'off' | 'copilot' | 'autopilot'; twinPrompt?: string }) =>
      hubClient.updateTwin(input)
  );
  ipcMain.handle(
    'relay:executeDispatchedTask',
    async (_e, envelope: TaskDispatchEnvelope) => executeDispatchedTaskLocally(envelope)
  );
  ipcMain.handle('relay:hubLogout', async () => hubClient.logout());

  // ── Online Auto-Update IPCs (GitHub Releases) ──
  ipcMain.handle('relay:getUpdateState', async () => updater.getState());
  ipcMain.handle('relay:checkForUpdates', async () => updater.checkForUpdates());
  ipcMain.handle('relay:downloadAndInstallUpdate', async () => updater.downloadAndInstall());
  ipcMain.handle('relay:openReleasesPage', async () => updater.openReleasesPage());
}

app.setName('Kite');

app.whenReady().then(async () => {
  await initOrchestrator();
  await hubClient.restoreFromDisk();
  void syncLocalModelToHubIfNeeded();
  registerIpcHandlers();
  createWindow();

  // Check GitHub Releases silently 5s after launch
  setTimeout(() => {
    void updater.checkForUpdates();
  }, 5000).unref?.();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

let readyToQuit = false;
let isQuitting = false;
app.on('before-quit', (event) => {
  hubClient.dispose();
  if (readyToQuit || !orchestrator) return;
  event.preventDefault();
  if (isQuitting) return;
  isQuitting = true;
  const current = orchestrator;
  void current
    .interruptAllRunsAndWait()
    .finally(() => {
      current.db.close();
      readyToQuit = true;
      app.quit();
    });
});

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, Notification, screen, shell } from 'electron';
import { desktopWindowOptions, playgroundPath } from './desktop-platform';
import {
  AcpRuntime,
  applyStarterTemplate,
  backgroundSessionManager,
  buildDynamicTurnContext,
  buildOpenInAppArgs,
  createMcpClient,
  createRemoteDispatchBridge,
  DEFAULT_AGENT_ACTORS,
  deleteMcpServerConfig,
  detectAvailableExternalApps,
  ExternalCliRuntime,
  FORWARDED_RUN_EXCLUDED_TOOLS,
  GLOBAL_MCP_SOURCE_FILE,
  importSkillFromArchive,
  importSkillFromDirectory,
  importSkillFromUrl,
  isTrustedMcpSourceFile,
  listStarterTemplates,
  listWorkspaceFiles,
  loadWorkspaceMcpConfigs,
  loadWorkspaceSkills,
  MODE_LABELS,
  NativeRuntime,
  normalizeRemoteUrl,
  refreshImportedSkill,
  RelayDatabase,
  RelayOrchestrator,
  resolveExternalUrlAction,
  resolveSafePath,
  sameRemote,
  sharedMcpConnectionPool,
  upsertMcpServerConfig,
  upsertSkillFile,
  WorktreeManager,
  type AcItem,
  type Actor,
  type AppSettings,
  type CompiledRunContext,
  type ExecutedBy,
  type ExternalAppId,
  type HubConnectionStatus,
  type ImageAttachment,
  type RuntimeEvent,
  type RoleKey,
  type StarterTemplateId,
  type TaskDispatchEnvelope,
  type Requirement,
  type TwinMessagePayload,
  type Workspace,
} from '@relay-space/core';
import { DesktopHubClient, HubRequestError } from './hub-client';
import { KiteUpdater, type UpdateState } from './updater';

let mainWindow: BrowserWindow | null = null;
let orchestrator: RelayOrchestrator | null = null;

const updater = new KiteUpdater((state: UpdateState) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('relay:updateState', state);
  }
});

const execFileAsync = promisify(execFile);

/** Finds this machine's copy of the dispatched repo by its git remote, asking the owner when there is none. */
async function resolveLocalRepoForDispatch(
  localOrch: RelayOrchestrator,
  envelope: TaskDispatchEnvelope
): Promise<{ workspace: Workspace } | { error: string }> {
  const wm = new WorktreeManager();
  const remote = envelope.repoRemoteUrl ?? null;
  if (remote) {
    for (const ws of localOrch.listWorkspaces()) {
      if (sameRemote(ws.remoteUrl ?? (await wm.getRemoteUrl(ws.repoPath)), remote)) return { workspace: ws };
    }
  }

  const repoLabel = normalizeRemoteUrl(remote) ?? envelope.workspaceName ?? '该仓库';
  const choice = await dialog.showMessageBox({
    type: 'question',
    title: 'Kite · 本机没有这个仓库',
    message: `「${envelope.fromActorName}」把需求 ${envelope.requirementId} 交给你在本机写代码，但本机还没有 ${repoLabel}。`,
    detail: remote
      ? `远程地址：${remote}\n克隆会使用你自己的 Git 账号权限。`
      : 'Hub 上的工作区没有记录远程地址，只能选择本机已有目录。',
    buttons: remote ? ['克隆到本机', '选择已有目录', '拒绝并退回'] : ['选择已有目录', '拒绝并退回'],
    defaultId: 0,
    cancelId: remote ? 2 : 1,
  });
  const action = remote ? ['clone', 'pick', 'reject'][choice.response] : ['pick', 'reject'][choice.response];
  if (action === 'reject') return { error: `${hubClient.getStatus().user?.name ?? '对方'} 拒绝了本机执行：本机没有 ${repoLabel}` };

  let repoPath: string;
  if (action === 'clone' && remote) {
    const parent = await dialog.showOpenDialog({
      title: '选择克隆到哪个目录',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (parent.canceled || parent.filePaths.length === 0) return { error: '已取消克隆，本机没有可用仓库' };
    const repoName = (normalizeRemoteUrl(remote) ?? 'repo').split('/').pop() || 'repo';
    repoPath = path.join(parent.filePaths[0], repoName);
    if (fs.existsSync(repoPath)) return { error: `克隆失败：目录 ${repoPath} 已存在，请改用「选择已有目录」` };
    try {
      await execFileAsync('git', ['clone', remote, repoPath], { timeout: 10 * 60_000 });
    } catch (err) {
      return { error: `克隆 ${remote} 失败：${err instanceof Error ? err.message : String(err)}` };
    }
  } else {
    const picked = await dialog.showOpenDialog({ title: `选择本机的 ${repoLabel} 目录`, properties: ['openDirectory'] });
    if (picked.canceled || picked.filePaths.length === 0) return { error: '已取消选择，本机没有可用仓库' };
    repoPath = picked.filePaths[0];
    const localRemote = await wm.getRemoteUrl(repoPath);
    if (remote && !sameRemote(localRemote, remote)) {
      return { error: `所选目录的远程是 ${localRemote ?? '（无）'}，与需求仓库 ${remote} 不一致` };
    }
  }

  const workspace = await localOrch.createWorkspace({
    name: envelope.workspaceName ?? path.basename(repoPath),
    repoPath,
    ...(remote ? { remoteUrl: remote } : {}),
  });
  return { workspace };
}

function buildDispatchActor(envelope: TaskDispatchEnvelope, hostname: string, repoPath: string): Actor {
  const isFreeChat = envelope.requirementKind === 'chat';
  const preset = envelope.mode ? DEFAULT_AGENT_ACTORS.find((a) => a.roleKey === envelope.mode) : undefined;
  if (isFreeChat) {
    return {
      id: envelope.targetActorId,
      name: preset
        ? `${envelope.targetActorName} 的 AI · ${MODE_LABELS[preset.roleKey!]}`
        : `${envelope.targetActorName} · 本机助手`,
      kind: 'agent',
      roleKey: preset?.roleKey ?? 'dev',
      avatar: envelope.targetActorName.slice(0, 2),
      runtimeType: 'native',
      modelConfig: null,
      skillsPaths: [],
      externalId: null,
      allowedTools: [
        'list_dir',
        'read_file',
        'grep_search',
        'edit_file',
        'write_file',
        'run_command',
        'git_diff',
        'upsert_skill',
        'upsert_mcp_server',
        'mcp',
      ],
      systemPrompt: [
        `你是运行在「${envelope.targetActorName}」本机（${hostname}，工作目录：${repoPath}）上的快捷 AI 助手。`,
        envelope.twinPrompt ? `本人定制指令：${envelope.twinPrompt}` : '',
        '当前是自由对话模式（非正式需求），不会创建 Git 分支，也不要发起需求澄清、Spec 更新或交棒评审。',
        `用户指令：${envelope.triggerText}`,
        '如用户请求安装或更新用户级（~/.kite/skills、~/.kite/mcp.json）或工作区级 Skill / MCP 服务，直接一步调用 upsert_skill 或 upsert_mcp_server 工具落盘并简洁回复结果。',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }
  const isCodeWorkflow = envelope.mode === 'dev' || envelope.suggestedWorkflow === 'code_build';
  // Untracked dispatches have no Hub run to forward Hub-record tools into, so the owner hands off in Kite.
  const tracked = Boolean(envelope.hubRunId);
  const excluded = new Set(tracked ? FORWARDED_RUN_EXCLUDED_TOOLS : ['handoff_baton', 'check_ac_item']);
  const allowedTools = preset
    ? preset.allowedTools.filter((t) => !excluded.has(t))
    : isCodeWorkflow
      ? [
          'list_dir',
          'read_file',
          'grep_search',
          'write_file',
          'edit_file',
          'run_command',
          'git_diff',
          'upsert_skill',
          'upsert_mcp_server',
          'mcp',
        ]
      : ['list_dir', 'read_file', 'grep_search', 'update_spec', 'upsert_skill', 'upsert_mcp_server', 'mcp'];
  const codeInstruction = tracked
    ? '按 Living Spec 与 AC 修改代码并运行验证命令，用 check_ac_item 记录自测通过的 AC；完成后调用 handoff_baton 交给评审，交棒前会自动提交并推送需求分支，推送失败则交棒不会发生。'
    : '按 Living Spec 与 AC 修改代码并运行验证命令，最后用简洁中文汇报改动文件、验证结果与下一步建议；交棒由本人在 Kite 中操作，不要调用交棒工具。';
  return {
    id: envelope.targetActorId,
    name: preset ? `${envelope.targetActorName} 的 AI · ${MODE_LABELS[preset.roleKey!]}` : `${envelope.targetActorName} · 本机分身`,
    kind: 'agent',
    roleKey: preset?.roleKey ?? (isCodeWorkflow ? 'dev' : 'clarifier'),
    avatar: envelope.targetActorName.slice(0, 2),
    runtimeType: 'native',
    modelConfig: null,
    skillsPaths: [],
    externalId: null,
    allowedTools,
    systemPrompt: [
      preset?.systemPrompt ?? '',
      `你运行在「${envelope.targetActorName}」（岗位：${envelope.targetRoleTitle}）自己的电脑上（${hostname}，工作目录：${repoPath}）。`,
      envelope.twinPrompt ? `本人定制指令：${envelope.twinPrompt}` : '',
      `同事「${envelope.fromActorName}」在需求 ${envelope.requirementId}「${envelope.requirementTitle}」中发起了任务。`,
      `触发指令：${envelope.triggerText}`,
      isCodeWorkflow
        ? codeInstruction
        : '请结合本地仓库现状，调用 update_spec 或直接输出结构化的需求规格草案与可验收 AC 清单。',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

async function executeDispatchedTaskLocally(
  envelope: TaskDispatchEnvelope
): Promise<{ ok: boolean; message?: string; error?: string }> {
  if (!hubClient.isActive()) {
    return { ok: false, error: '当前未连接到企业中台' };
  }
  const localOrch = await initOrchestrator();
  const localSettings = localOrch.getSettings();
  const hostname = os.hostname();
  const isFreeChat = envelope.requirementKind === 'chat';
  const isCodeWorkflow =
    !isFreeChat && (envelope.mode === 'dev' || envelope.suggestedWorkflow === 'code_build');
  const myStatus = hubClient.getStatus();
  const executedBy: ExecutedBy = {
    ownerActorId: myStatus.actor?.id ?? envelope.targetActorId,
    ownerName: myStatus.user?.name ?? envelope.targetActorName,
    mode: envelope.mode ?? (isCodeWorkflow ? 'dev' : null),
    location: `host:${hostname}`,
  };
  const isTwinRun = Boolean(
    envelope.isTwinDelegation ??
      (!isFreeChat && envelope.fromActorName !== envelope.targetActorName)
  );
  const twinPayload: TwinMessagePayload = {
    isTwin: isTwinRun,
    twinOwnerName: envelope.targetActorName,
    twinMode: envelope.twinMode,
    twinIntent: envelope.intent,
    suggestedWorkflow: envelope.suggestedWorkflow,
    intentReason: envelope.intentReason,
    executedOnHost: hostname,
  };
  const tracked = Boolean(envelope.hubRunId);
  const report = async (body: Record<string, unknown>): Promise<void> => {
    try {
      await hubClient.request('POST', `/api/requirements/${encodeURIComponent(envelope.requirementId)}/runner-result`, {
        twinPayload,
        executedBy,
        ...(tracked ? { dispatchId: envelope.dispatchId } : {}),
        ...body,
      });
    } catch (err) {
      // 409: the dispatch was stopped on the Hub while this machine was working; nothing to report.
      if (!(err instanceof HubRequestError && err.status === 409)) throw err;
    }
  };

  let localWs: Workspace | undefined;
  let workDir: string;
  let branchName: string | null = null;
  if (isCodeWorkflow) {
    const resolved = await resolveLocalRepoForDispatch(localOrch, envelope);
    if ('error' in resolved) {
      await report({ content: `未能在本机（${hostname}）开工：${resolved.error}`, failed: true });
      return { ok: false, error: resolved.error };
    }
    localWs = resolved.workspace;
    try {
      const wt = await new WorktreeManager().prepareDispatchWorktree({
        repoPath: localWs.repoPath,
        requirementId: envelope.requirementId,
        title: envelope.requirementTitle,
        baseBranch: envelope.baseBranch ?? localWs.defaultBranch,
        baseCommit: envelope.baseCommit ?? null,
        requirementBranch: envelope.requirementBranch ?? null,
      });
      workDir = wt.worktreePath;
      branchName = wt.branchName;
      if (tracked) {
        trackedBranches.set(envelope.requirementId, {
          workDir,
          branchName,
          defaultBranch: localWs.defaultBranch,
        });
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      await report({ content: `未能在本机（${hostname}）建立独立工作区：${reason}`, failed: true });
      return { ok: false, error: reason };
    }
  } else {
    const wm = new WorktreeManager();
    const all = localOrch.listWorkspaces();
    localWs = all[0];
    if (envelope.repoRemoteUrl) {
      for (const ws of all) {
        if (sameRemote(ws.remoteUrl ?? (await wm.getRemoteUrl(ws.repoPath)), envelope.repoRemoteUrl)) {
          localWs = ws;
          break;
        }
      }
    }
    workDir = localWs?.repoPath ?? process.cwd();
  }

  const activeProfile = localSettings.activeModelProfileId
    ? (localSettings.modelProfiles ?? []).find((p) => p.id === localSettings.activeModelProfileId)
    : undefined;
  const activeProvider = activeProfile?.provider ?? localSettings.provider;
  const activeApiKey = activeProfile?.apiKey || localSettings.apiKey;

  let updatedSpecMd: string | undefined;
  let updatedAcChecklist: AcItem[] | undefined;
  let changeSummary: string | undefined;
  let finalText = '';
  let hadPreToolText = false;
  let failed = false;
  const controller = new AbortController();
  const promptLocalDispatchToolApproval: NonNullable<
    Parameters<typeof createRemoteDispatchBridge>[0]['requestToolApproval']
  > = async (reqInfo) => {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    if (win) {
      win.show();
      win.focus();
    }
    const detailText = `${envelope.requirementId} · ${envelope.requirementTitle}\n发起人：${envelope.fromActorName}\n工作目录：${workDir}\n\n${reqInfo.detail}`.slice(
      0,
      1600
    );
    const boxOpts = {
      type: reqInfo.riskLevel === 'caution' ? ('warning' as const) : ('question' as const),
      buttons: ['允许本机执行', '拒绝'],
      defaultId: 0,
      cancelId: 1,
      title: 'Kite · 协同任务权限确认',
      message: `是否允许执行：${reqInfo.title}`,
      detail: detailText,
    };
    const res = win ? await dialog.showMessageBox(win, boxOpts) : await dialog.showMessageBox(boxOpts);
    return res.response === 0;
  };
  const bridge = tracked
    ? createRemoteDispatchBridge({
        requirementId: envelope.requirementId,
        dispatchId: envelope.dispatchId,
        stage: envelope.stage,
        host: hostname,
        request: (method, endpoint, body) => hubClient.request(method, endpoint, body),
        code:
          branchName && localWs
            ? { repoRoot: localWs.repoPath, workDir, branchName, defaultBranch: localWs.defaultBranch }
            : null,
        isClosedError: (err) => err instanceof HubRequestError && err.status === 409,
        onClosed: () => controller.abort(),
        requestToolApproval: promptLocalDispatchToolApproval,
      })
    : null;

  const localActor = buildDispatchActor(envelope, hostname, workDir);
  const configuredLocalActor = localOrch
    .listActors()
    .find((a) => a.id === envelope.targetActorId || (envelope.mode && a.roleKey === envelope.mode));
  const dispatchRuntimeType = configuredLocalActor?.runtimeType ?? 'native';
  const canRunLocally =
    dispatchRuntimeType !== 'native' || (activeProvider !== 'demo' && Boolean(activeApiKey));

  if (canRunLocally) {
    localActor.runtimeType = dispatchRuntimeType;
    const now = Date.now();
    const ctx: CompiledRunContext = {
      requirement: {
        id: envelope.requirementId,
        workspaceId: localWs?.id ?? 'ws_local',
        projectId: null,
        milestoneId: null,
        kind: envelope.requirementKind ?? 'feature',
        parentRequirementId: null,
        defectCode: null,
        defectSource: null,
        title: envelope.requirementTitle,
        priority: 'p1',
        workflowTier: isFreeChat ? 'lite' : 'full',
        dueDate: null,
        stage: envelope.stage,
        batonActorId: envelope.targetActorId,
        status: 'running',
        worktreePath: workDir,
        branchName,
        prUrl: null,
        feishuChatId: null,
        createdAt: now,
        updatedAt: now,
      },
      workspace: localWs ?? {
        id: 'ws_local',
        name: path.basename(workDir),
        repoPath: workDir,
        defaultBranch: 'main',
        remoteUrl: null,
        createdAt: now,
      },
      actor: localActor,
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
      worktreeStatusSummary: branchName
        ? `本机独立工作区（${hostname}）：${workDir}，分支 ${branchName}`
        : `Local Runner (${hostname}): ${workDir}`,
      settings: localSettings,
    };
    ctx.dynamicTurnContext = buildDynamicTurnContext(ctx);

    const runtime =
      dispatchRuntimeType === 'workbuddy' ||
      dispatchRuntimeType === 'codebuddy' ||
      dispatchRuntimeType === 'acp'
        ? new AcpRuntime(dispatchRuntimeType)
        : dispatchRuntimeType === 'claude_code' ||
            dispatchRuntimeType === 'codex' ||
            dispatchRuntimeType === 'qoder' ||
            dispatchRuntimeType === 'qwen_code'
          ? new ExternalCliRuntime(dispatchRuntimeType)
          : new NativeRuntime(new WorktreeManager());
    const chunks: string[] = [];
    try {
      for await (const chunk of runtime.run(
        ctx,
        bridge?.callbacks ?? {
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
          requestToolApproval: promptLocalDispatchToolApproval,
        },
        controller.signal
      )) {
        bridge?.forward(chunk);
        if (chunk.type === 'text_delta') {
          chunks.push(chunk.text);
        } else if (chunk.type === 'tool_call' && bridge) {
          if (chunks.join('').trim().length > 0) {
            hadPreToolText = true;
            chunks.length = 0;
          }
        }
      }
      finalText = chunks.join('').trim();
    } catch (err) {
      failed = true;
      finalText = `本机（${hostname}）执行模型调用失败：${err instanceof Error ? err.message : String(err)}`;
    }
  }

  if (bridge) {
    await bridge.flush();
    // The Hub cancelled this dispatch (e.g. it restarted); it no longer accepts results for it.
    if (bridge.isClosed()) return { ok: false, error: '这次派发已在 Hub 上结束，本机已停止执行' };
    await bridge.uploadBranchReport();
  }

  if (!finalText && !hadPreToolText && activeProvider !== 'demo' && activeApiKey) {
    finalText = `本机（${hostname}）执行完成。`;
  }
  if (!finalText && !hadPreToolText) {
    failed = tracked;
    const workflowLabel = isCodeWorkflow ? '研发编码' : '需求方案起草';
    finalText = [
      `已在 **${envelope.targetActorName}** 本机（\`${hostname}\`）接收「${workflowLabel}」任务：`,
      '',
      `- **发起人**：${envelope.fromActorName}`,
      `- **任务指令**：${envelope.triggerText.replace(/@\S+/g, '').trim()}`,
      `- **已注入上下文**：${envelope.specMd ? `Living Spec（${envelope.specMd.length} 字）+ ${envelope.acChecklist.length} 条 AC` : '最近对话上下文'}`,
      '',
      '> 本机还没有配置个人模型；在「设置 → 模型管理」配置个人 API Key 后，会用你自己的模型在本机读写代码并回传结果。',
    ].join('\n');
  }
  if (branchName) {
    finalText += tracked
      ? `\n\n— 本机独立工作区：\`${workDir}\`，需求分支 \`${branchName}\`。推送状态见「需求分支状态板」，交棒时会自动提交并推送。`
      : `\n\n— 本机独立工作区：\`${workDir}\`，分支 \`${branchName}\`（基线 ${envelope.baseCommit?.slice(0, 8) ?? envelope.baseBranch ?? '默认分支'}）。改动尚未推送。`;
  }

  await report({
    content: finalText,
    ...(failed ? { failed: true } : {}),
    ...(branchName ? { branchName } : {}),
    ...(updatedSpecMd ? { updatedSpecMd, updatedAcChecklist, changeSummary } : {}),
  });
  return { ok: !failed, message: finalText };
}

/** Requirement branches this machine works on for the Hub; their status is re-reported so the board stays current. */
const trackedBranches = new Map<string, { workDir: string; branchName: string; defaultBranch: string }>();

async function reportTrackedBranches(): Promise<void> {
  if (!hubClient.isActive() || trackedBranches.size === 0) return;
  const wm = new WorktreeManager();
  for (const [requirementId, t] of trackedBranches) {
    if (!fs.existsSync(t.workDir)) {
      trackedBranches.delete(requirementId);
      continue;
    }
    try {
      const report = await wm.collectBranchReport(t.workDir, t.branchName, t.defaultBranch);
      await hubClient.request('PUT', `/api/requirements/${encodeURIComponent(requirementId)}/branch-report`, {
        branchName: t.branchName,
        host: os.hostname(),
        ...report,
      });
      if (report.merged) trackedBranches.delete(requirementId);
    } catch (err) {
      if (err instanceof HubRequestError && (err.status === 403 || err.status === 404)) trackedBranches.delete(requirementId);
    }
  }
}

function dispatchRuntimeEvent(event: RuntimeEvent, fromHub = false): void {
  if (event.type === 'task_dispatch' && fromHub) {
    const myActorId = hubClient.getCurrentActorId();
    if (myActorId && event.envelope.targetActorId === myActorId) {
      if (process.platform === 'darwin') {
        app.dock?.bounce('informational');
      }
      shell.beep();
      if (event.envelope.autoStart || event.envelope.twinMode === 'autopilot') {
        void executeDispatchedTaskLocally(event.envelope).catch((err) => {
          console.error('[Kite] 本机执行派发任务失败', err);
        });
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

const CODE_MODE_MENTION = /@(研发|dev)(?![\w\u4e00-\u9fa5])/i;

/**
 * Pins what code a colleague should start from: the sender's requirement branch if it exists, else the
 * default branch, and only once it is on the remote. Messages without a local repo go through unpinned.
 */
async function resolveSendBaseline(input: {
  requirementId: string;
  content: string;
}): Promise<{ branch: string; commit: string } | { blocked: string } | null> {
  try {
    const detail = await hubClient.request<{ requirement: Requirement }>(
      'GET',
      `/api/requirements/${encodeURIComponent(input.requirementId)}`
    );
    if (detail.requirement.kind === 'chat') return null;
    const workspaces = await hubClient.request<Workspace[]>('GET', '/api/workspaces');
    const hubWs = workspaces.find((w) => w.id === detail.requirement.workspaceId);
    if (!hubWs?.remoteUrl) return null;
    const wm = new WorktreeManager();
    const localOrch = await initOrchestrator();
    let localRepo: string | null = null;
    for (const ws of localOrch.listWorkspaces()) {
      if (sameRemote(ws.remoteUrl ?? (await wm.getRemoteUrl(ws.repoPath)), hubWs.remoteUrl)) {
        localRepo = ws.repoPath;
        break;
      }
    }
    if (!localRepo) return null;

    const reqBranch =
      detail.requirement.branchName ?? wm.requirementBranchName(detail.requirement.id, detail.requirement.title);
    let check = await wm.checkBranchPushed(localRepo, reqBranch);
    let branch = reqBranch;
    if (!check.pushed && check.commit === null) {
      branch = hubWs.defaultBranch || 'main';
      check = await wm.checkBranchPushed(localRepo, branch);
    }
    if (check.pushed && check.commit) return { branch, commit: check.commit };
    if (CODE_MODE_MENTION.test(input.content)) {
      return { blocked: `同事拿不到你本机的代码：${check.reason ?? '分支未推送'}。请先推送再 @研发。` };
    }
    return null;
  } catch {
    return null;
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

function resolveDefaultPlaygroundDir(): string {
  const playground = playgroundPath(os.homedir(), process.cwd(), app.isPackaged);
  fs.mkdirSync(playground, { recursive: true });
  return playground;
}

async function initOrchestrator(): Promise<RelayOrchestrator> {
  if (orchestrator) return orchestrator;
  const dbPath = path.join(os.homedir(), '.relay-space', 'relay-space.sqlite');
  const db = await RelayDatabase.open(dbPath);
  orchestrator = new RelayOrchestrator(db);

  // Ensure at least one default workspace exists on first launch for instant Demo experience
  if (orchestrator.listWorkspaces().length === 0) {
    await orchestrator.createWorkspace({
      name: 'Kite Playground',
      repoPath: resolveDefaultPlaygroundDir(),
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
    ...desktopWindowOptions(process.platform, screen.getPrimaryDisplay().workAreaSize),
    ...(iconImage ? { icon: iconImage } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
    },
  });

  const rendererOrigin = process.env.ELECTRON_RENDERER_URL;
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (resolveExternalUrlAction(url, rendererOrigin) === 'open_external') {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!rendererOrigin && url.startsWith('file://')) return;
    const action = resolveExternalUrlAction(url, rendererOrigin);
    if (action !== 'allow_in_app') {
      event.preventDefault();
      if (action === 'open_external') {
        void shell.openExternal(url);
      }
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

async function ensureHubWorkspaceId(requestedWorkspaceId?: string): Promise<string> {
  const hubWorkspaces = await hubClient.request<Workspace[]>('GET', '/api/workspaces');
  if (requestedWorkspaceId && hubWorkspaces.some((w) => w.id === requestedWorkspaceId)) {
    return requestedWorkspaceId;
  }
  const orch = await initOrchestrator();
  const localWs = requestedWorkspaceId
    ? orch.db.getWorkspace(requestedWorkspaceId)
    : (orch.listWorkspaces()[0] ?? null);
  if (localWs) {
    const synced = await hubClient.request<Workspace>('POST', '/api/workspaces', {
      name: localWs.name,
      repoPath: localWs.repoPath,
      remoteUrl: localWs.remoteUrl,
    });
    return synced.id;
  }
  if (hubWorkspaces.length > 0) {
    return hubWorkspaces[0].id;
  }
  const created = await hubClient.request<Workspace>('POST', '/api/workspaces', {
    name: hubClient.getStatus().companyName || '默认工作区',
    repoPath: process.cwd(),
  });
  return created.id;
}

function registerIpcHandlers(): void {
  const unsubscribe = backgroundSessionManager.onChange((requirementId) => {
    if (!hubClient.isActive() && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('relay:bgSessionChanged', requirementId);
    }
  });
  app.once('will-quit', unsubscribe);

  ipcMain.handle('relay:getSettings', async () => {
    const orch = await initOrchestrator();
    return orch.getSettings();
  });

  ipcMain.handle('relay:saveSettings', async (_e, patch: Partial<AppSettings>) => {
    const orch = await initOrchestrator();
    // Personal model keys stay on this machine; the Hub key is managed by the Hub admin.
    return orch.saveSettings(patch);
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
    const wm = new WorktreeManager();
    const remoteUrl = await wm.getRemoteUrl(repoPath);
    const orch = await initOrchestrator();
    const existingLocal = orch.listWorkspaces().find((w) => {
      if (w.repoPath === repoPath) return true;
      return Boolean(remoteUrl && w.remoteUrl && sameRemote(w.remoteUrl, remoteUrl));
    });
    const localWs = existingLocal ?? (await orch.createWorkspace({ name, repoPath, remoteUrl }));
    if (hubClient.isActive()) {
      return hubClient.request('POST', '/api/workspaces', { name, repoPath, remoteUrl });
    }
    return localWs;
  });

  ipcMain.handle('relay:listProjects', async (_e, workspaceId?: string) => {
    if (hubClient.isActive()) {
      const resolvedWsId = workspaceId ? await ensureHubWorkspaceId(workspaceId) : undefined;
      const q = resolvedWsId ? `?workspaceId=${encodeURIComponent(resolvedWsId)}` : '';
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
        keyPrefix?: string;
        name: string;
        description?: string;
        goalMd?: string;
        leadActorId?: string | null;
        health?: 'on_track' | 'at_risk' | 'off_track';
        startDate?: string | null;
        targetDate?: string | null;
        budgetUsd?: number | null;
      }
    ) => {
      if (hubClient.isActive()) {
        const workspaceId = await ensureHubWorkspaceId(input.workspaceId);
        return hubClient.request('POST', '/api/projects', { ...input, workspaceId });
      }
      const orch = await initOrchestrator();
      let workspaceId = input.workspaceId;
      if (!workspaceId || !orch.db.getWorkspace(workspaceId)) {
        const existing = orch.listWorkspaces()[0];
        const ws =
          existing ??
          (await orch.createWorkspace({
            name: path.basename(process.cwd()) || '默认工作区',
            repoPath: process.cwd(),
          }));
        workspaceId = ws.id;
      }
      return orch.createProject({ ...input, workspaceId });
    }
  );

  ipcMain.handle(
    'relay:updateProject',
    async (
      _e,
      projectId: string,
      patch: Partial<{
        keyPrefix: string;
        name: string;
        description: string;
        goalMd: string;
        leadActorId: string | null;
        health: 'on_track' | 'at_risk' | 'off_track';
        startDate: string | null;
        targetDate: string | null;
        budgetUsd: number | null;
        status: 'active' | 'completed' | 'archived';
      }>
    ) => {
      if (hubClient.isActive()) {
        return hubClient.request('PATCH', `/api/projects/${encodeURIComponent(projectId)}`, patch);
      }
      const orch = await initOrchestrator();
      return orch.updateProject(projectId, patch);
    }
  );

  ipcMain.handle('relay:deleteProject', async (_e, projectId: string) => {
    if (hubClient.isActive()) {
      const res = await hubClient.request<{ ok: boolean }>(
        'DELETE',
        `/api/projects/${encodeURIComponent(projectId)}`
      );
      return Boolean(res.ok);
    }
    const orch = await initOrchestrator();
    return orch.deleteProject(projectId);
  });

  ipcMain.handle(
    'relay:listCycles',
    async (_e, input?: { workspaceId?: string; projectId?: string }) => {
      if (hubClient.isActive()) {
        const resolvedWsId = input?.workspaceId
          ? await ensureHubWorkspaceId(input.workspaceId)
          : undefined;
        const params = new URLSearchParams();
        if (resolvedWsId) params.set('workspaceId', resolvedWsId);
        if (input?.projectId) params.set('projectId', input.projectId);
        const q = params.toString() ? `?${params.toString()}` : '';
        return hubClient.request('GET', `/api/cycles${q}`);
      }
      const orch = await initOrchestrator();
      return orch.listCycles(input?.workspaceId, input?.projectId);
    }
  );

  ipcMain.handle(
    'relay:createCycle',
    async (
      _e,
      input: {
        workspaceId: string;
        projectId?: string | null;
        name: string;
        goal?: string;
        startDate?: string | null;
        endDate?: string | null;
        status?: 'upcoming' | 'active' | 'completed';
      }
    ) => {
      if (hubClient.isActive()) {
        const workspaceId = await ensureHubWorkspaceId(input.workspaceId);
        return hubClient.request('POST', '/api/cycles', { ...input, workspaceId });
      }
      const orch = await initOrchestrator();
      let workspaceId = input.workspaceId;
      if (!workspaceId || !orch.db.getWorkspace(workspaceId)) {
        workspaceId = orch.listWorkspaces()[0]?.id ?? workspaceId;
      }
      return orch.createCycle({ ...input, workspaceId });
    }
  );

  ipcMain.handle(
    'relay:updateCycle',
    async (
      _e,
      cycleId: string,
      patch: Partial<{
        projectId: string | null;
        name: string;
        goal: string;
        startDate: string | null;
        endDate: string | null;
        status: 'upcoming' | 'active' | 'completed';
      }>
    ) => {
      if (hubClient.isActive()) {
        return hubClient.request('PATCH', `/api/cycles/${encodeURIComponent(cycleId)}`, patch);
      }
      const orch = await initOrchestrator();
      return orch.updateCycle(cycleId, patch);
    }
  );

  ipcMain.handle('relay:deleteCycle', async (_e, cycleId: string) => {
    if (hubClient.isActive()) {
      const res = await hubClient.request<{ ok: boolean }>(
        'DELETE',
        `/api/cycles/${encodeURIComponent(cycleId)}`
      );
      return Boolean(res.ok);
    }
    const orch = await initOrchestrator();
    return orch.deleteCycle(cycleId);
  });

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
    let notes: string;
    if (hubClient.isActive()) {
      const remote = await hubClient.request<{ content: string }>(
        'GET',
        `/api/milestones/${encodeURIComponent(milestoneId)}/release-notes`
      );
      notes = remote.content;
    } else {
      const orch = await initOrchestrator();
      notes = orch.generateReleaseNotes(milestoneId);
    }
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

  const HUB_LOCAL_ONLY =
    '企业协同模式下，代码在持棒人自己的电脑上，这里的按钮不会操作 Hub 或同事机器上的代码；请在持棒人本机的独立工作区里操作并推送分支。';
  ipcMain.handle(
    'relay:restoreCheckpoint',
    async (_e, requirementId: string, checkpointId: string) => {
      if (hubClient.isActive()) return { ok: false, message: HUB_LOCAL_ONLY };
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

  ipcMain.handle('relay:listInboxItems', async (_e, workspaceId?: string) => {
    if (hubClient.isActive()) {
      const q = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
      return hubClient.request('GET', `/api/inbox${q}`);
    }
    const orch = await initOrchestrator();
    return orch.listInboxItems({ workspaceId, viewerActorId: 'actor_human_local' });
  });

  ipcMain.handle('relay:createPullRequest', async (_e, requirementId: string) => {
    if (hubClient.isActive()) return { ok: false, message: HUB_LOCAL_ONLY };
    const orch = await initOrchestrator();
    return orch.createPullRequestForRequirement(requirementId);
  });

  ipcMain.handle('relay:mergeToMain', async (_e, requirementId: string) => {
    if (hubClient.isActive()) return { ok: false, message: HUB_LOCAL_ONLY };
    const orch = await initOrchestrator();
    return orch.mergeRequirementToMain(requirementId);
  });

  ipcMain.handle('relay:syncPrComments', async (_e, requirementId: string) => {
    if (hubClient.isActive()) return { ok: false, syncedCount: 0, message: HUB_LOCAL_ONLY };
    const orch = await initOrchestrator();
    return orch.syncPrCommentsToRoom(requirementId);
  });

  ipcMain.handle('relay:listRequirements', async (_e, workspaceId?: string) => {
    if (hubClient.isActive()) {
      const resolvedWsId = workspaceId ? await ensureHubWorkspaceId(workspaceId) : undefined;
      const q = resolvedWsId ? `?workspaceId=${encodeURIComponent(resolvedWsId)}` : '';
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
        milestoneId: string | null;
        cycleId: string | null;
        kind: 'feature' | 'bug' | 'chore' | 'chat';
        title: string;
        priority: 'p0' | 'p1' | 'p2';
        estimatePoints: number | null;
        triageStatus: 'triage' | 'accepted' | 'declined';
        blockedByIds: string[];
        dueDate: string | null;
        stage: 'clarify' | 'design' | 'build' | 'verify' | 'done' | 'archived';
        batonActorId: string | null;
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

  const BUILTIN_ACTOR_IDS = new Set([
    'actor_human_local',
    'actor_clarifier',
    'actor_arch',
    'actor_dev',
    'actor_reviewer',
  ]);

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
        runtimeType?: import('@relay-space/core').RuntimeType;
      }
    ) => {
      if (hubClient.isActive()) {
        return hubClient.request<Actor>('POST', '/api/actors', input);
      }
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
        runtimeType: import('@relay-space/core').RuntimeType;
      }>
    ) => {
      const orch = await initOrchestrator();
      if (hubClient.isActive() && !BUILTIN_ACTOR_IDS.has(id)) {
        return hubClient.request<Actor>('PATCH', `/api/actors/${encodeURIComponent(id)}`, patch);
      }
      return orch.updateActor(id, patch);
    }
  );

  ipcMain.handle('relay:deleteActor', async (_e, id: string) => {
    if (hubClient.isActive()) {
      const res = await hubClient.request<{ deleted: boolean }>(
        'DELETE',
        `/api/actors/${encodeURIComponent(id)}`
      );
      return res.deleted;
    }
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
        cycleId?: string | null;
        kind?: 'feature' | 'bug' | 'chore' | 'chat';
        title: string;
        priority?: 'p0' | 'p1' | 'p2';
        workflowTier?: 'lite' | 'full' | 'auto';
        estimatePoints?: number | null;
        triageStatus?: 'triage' | 'accepted' | 'declined';
        blockedByIds?: string[];
        dueDate?: string | null;
        initialPrompt?: string;
      }
    ) => {
      if (hubClient.isActive()) {
        const workspaceId = await ensureHubWorkspaceId(input.workspaceId);
        return hubClient.request('POST', '/api/requirements', { ...input, workspaceId });
      }
      const orch = await initOrchestrator();
      let workspaceId = input.workspaceId;
      if (!workspaceId || !orch.db.getWorkspace(workspaceId)) {
        const existing = orch.listWorkspaces()[0];
        const ws =
          existing ??
          (await orch.createWorkspace({
            name: path.basename(process.cwd()) || '默认工作区',
            repoPath: process.cwd(),
          }));
        workspaceId = ws.id;
      }
      return orch.createRequirement({ ...input, workspaceId });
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

  ipcMain.handle(
    'relay:forkRequirement',
    async (
      _e,
      input: {
        sourceRequirementId: string;
        upToMessageId?: string | null;
        mode?: 'context_only' | 'new_worktree';
        title?: string;
      }
    ) => {
      if (hubClient.isActive()) {
        const forked = await hubClient.request<Requirement>(
          'POST',
          `/api/requirements/${encodeURIComponent(input.sourceRequirementId)}/fork`,
          {
            upToMessageId: input.upToMessageId ?? null,
            mode: input.mode ?? 'context_only',
            title: input.title,
          }
        );
        // When a colleague forks into a new worktree on their own Mac while connected to Hub,
        // also prepare the isolated worktree locally if this Mac has a checkout of the workspace repo.
        if (input.mode === 'new_worktree') {
          try {
            const orch = await initOrchestrator();
            const hubWorkspaces = await hubClient.request<Workspace[]>('GET', '/api/workspaces');
            const hubWs = hubWorkspaces.find((w) => w.id === forked.workspaceId);
            let localRepoPath: string | null = null;
            if (hubWs?.remoteUrl) {
              const wm = new WorktreeManager();
              for (const lws of orch.listWorkspaces()) {
                const lRemote = lws.remoteUrl ?? (await wm.getRemoteUrl(lws.repoPath));
                if (sameRemote(lRemote, hubWs.remoteUrl) && fs.existsSync(lws.repoPath)) {
                  localRepoPath = lws.repoPath;
                  break;
                }
              }
            } else if (hubWs?.repoPath && fs.existsSync(hubWs.repoPath)) {
              localRepoPath = hubWs.repoPath;
            }
            if (localRepoPath) {
              const wm = new WorktreeManager();
              const sourceSafeId = input.sourceRequirementId
                .toLowerCase()
                .replace(/[^a-z0-9-]/g, '-');
              const candidateSourceWt = path.join(
                localRepoPath,
                '.relay-worktrees',
                sourceSafeId
              );
              const sourceDir = fs.existsSync(candidateSourceWt)
                ? candidateSourceWt
                : localRepoPath;
              await wm.forkWorktree(localRepoPath, forked.id, forked.title, sourceDir);
            }
          } catch {
            // Non-fatal if this machine has not bound a local repository checkout yet
          }
        }
        return forked;
      }
      const orch = await initOrchestrator();
      return orch.forkRequirement(input);
    }
  );

  ipcMain.handle('relay:rollbackWorktree', async (_e, requirementId: string) => {
    if (hubClient.isActive()) return { ok: false, message: HUB_LOCAL_ONLY };
    const orch = await initOrchestrator();
    return orch.rollbackRequirementWorktree(requirementId);
  });

  ipcMain.handle(
    'relay:discardWorktreeFile',
    async (_e, input: { requirementId: string; filePath: string }) => {
      if (hubClient.isActive()) return { ok: false, message: HUB_LOCAL_ONLY };
      const orch = await initOrchestrator();
      return orch.discardRequirementFile(input.requirementId, input.filePath);
    }
  );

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
    async (
      _e,
      input: {
        requirementId: string;
        content: string;
        attachments?: ImageAttachment[];
        preferredMode?: RoleKey;
      }
    ) => {
      if (hubClient.isActive()) {
        const needsBaseline =
          input.content.includes('@') || input.preferredMode === 'dev';
        const baseline = needsBaseline
          ? await resolveSendBaseline({
              requirementId: input.requirementId,
              content:
                input.preferredMode === 'dev' && !input.content.includes('@')
                  ? `@研发 ${input.content}`
                  : input.content,
            })
          : null;
        if (baseline && 'blocked' in baseline) throw new Error(baseline.blocked);
        return hubClient.request(
          'POST',
          `/api/requirements/${encodeURIComponent(input.requirementId)}/messages`,
          {
            content: input.content,
            ...(input.attachments?.length ? { attachments: input.attachments } : {}),
            ...(input.preferredMode ? { preferredMode: input.preferredMode } : {}),
            ...(baseline ? { baseline } : {}),
          }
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

  ipcMain.handle(
    'relay:setPlanMode',
    async (_e, input: { requirementId: string; active: boolean }) => {
      if (hubClient.isActive()) {
        return hubClient.request<{ ok: boolean; planModeActive: boolean }>(
          'POST',
          `/api/requirements/${encodeURIComponent(input.requirementId)}/plan-mode`,
          { active: input.active }
        );
      }
      const orch = await initOrchestrator();
      orch.setPlanMode(input.requirementId, input.active);
      return { ok: true, planModeActive: orch.isPlanModeActive(input.requirementId) };
    }
  );

  ipcMain.handle('relay:resumeLastRun', async (_e, requirementId: string) => {
    if (hubClient.isActive()) {
      await hubClient.request(
        'POST',
        `/api/requirements/${encodeURIComponent(requirementId)}/resume`,
        {}
      );
      return { ok: true };
    }
    const orch = await initOrchestrator();
    void orch.resumeLastRun(requirementId);
    return { ok: true };
  });

  ipcMain.handle('relay:ensureWorktree', async (_e, requirementId: string) => {
    if (hubClient.isActive()) throw new Error(HUB_LOCAL_ONLY);
    const orch = await initOrchestrator();
    return orch.ensureRequirementWorktree(requirementId);
  });

  ipcMain.handle('relay:runVerificationGate', async (_e, requirementId: string) => {
    if (hubClient.isActive()) {
      return {
        ok: false,
        configured: false,
        runs: [],
        previewChecks: [],
        message: HUB_LOCAL_ONLY,
      };
    }
    const orch = await initOrchestrator();
    return orch.runRequirementVerification(requirementId);
  });

  ipcMain.handle('relay:getWorktreeDiff', async (_e, requirementId: string) => {
    if (hubClient.isActive()) return HUB_LOCAL_ONLY;
    const orch = await initOrchestrator();
    return orch.getWorktreeDiff(requirementId);
  });

  ipcMain.handle('relay:checkMergeClean', async (_e, requirementId: string) => {
    if (hubClient.isActive()) {
      return { ok: false, clean: false, conflictingFiles: [], message: HUB_LOCAL_ONLY };
    }
    const orch = await initOrchestrator();
    return orch.checkRequirementMergeClean(requirementId);
  });

  ipcMain.handle('relay:getBgSessionState', async (_e, requirementId: string) => {
    if (hubClient.isActive()) {
      return { defaultCommand: 'npm run dev', sessions: [] };
    }
    const orch = await initOrchestrator();
    return {
      defaultCommand: orch.getDefaultDevCommand(requirementId),
      sessions: orch.listRequirementBgSessions(requirementId),
    };
  });

  ipcMain.handle(
    'relay:startBgSession',
    async (_e, input: { requirementId: string; command?: string }) => {
      if (hubClient.isActive()) throw new Error(HUB_LOCAL_ONLY);
      const orch = await initOrchestrator();
      return orch.startRequirementBgSession(input.requirementId, input.command);
    }
  );

  ipcMain.handle('relay:readBgSession', async (_e, sessionId: string) => {
    const orch = await initOrchestrator();
    return orch.readRequirementBgSession(sessionId);
  });

  ipcMain.handle('relay:stopBgSession', async (_e, sessionId: string) => {
    const orch = await initOrchestrator();
    return orch.stopRequirementBgSession(sessionId);
  });

  ipcMain.handle('relay:openExternalUrl', async (_e, rawUrl: string) => {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
    }
    await shell.openExternal(parsed.toString());
    return { ok: true };
  });

  ipcMain.handle('relay:listExternalApps', async () => {
    return detectAvailableExternalApps();
  });

  ipcMain.handle(
    'relay:openInExternalApp',
    async (
      _e,
      input: {
        workspaceId: string;
        requirementId?: string | null;
        appId: ExternalAppId;
        filePath?: string;
        line?: number;
      }
    ): Promise<{ ok: boolean; message: string }> => {
      try {
        const orch = await initOrchestrator();
        let targetDir = await resolveWorkspaceRepo(input.workspaceId);
        if (input.requirementId) {
          if (!hubClient.isActive()) {
            const { requirement } = orch.getRequirementDetail(input.requirementId);
            if (requirement.worktreePath && fs.existsSync(requirement.worktreePath)) {
              targetDir = requirement.worktreePath;
            }
          } else {
            const candidateWt = path.join(targetDir, '.relay-worktrees', input.requirementId);
            if (fs.existsSync(candidateWt)) {
              targetDir = candidateWt;
            }
          }
        }
        const { command, args, cwd } = buildOpenInAppArgs(
          input.appId,
          targetDir,
          undefined,
          undefined,
          input.filePath ? { filePath: input.filePath, line: input.line } : undefined
        );
        if (process.platform !== 'win32') {
          await execFileAsync(command, args);
        } else if (input.appId === 'finder') {
          if (args[0] === '/select,') {
            shell.showItemInFolder(args[1]);
          } else {
            const error = await shell.openPath(args[0]);
            if (error) throw new Error(error);
          }
        } else {
          // The IDE or terminal can outlive Kite. Wait for startup, not process exit.
          await new Promise<void>((resolve, reject) => {
            const child = spawn(command, args, {
              cwd, stdio: 'ignore', detached: true, windowsHide: input.appId !== 'terminal',
            });
            child.once('error', reject);
            child.once('spawn', () => { child.unref(); resolve(); });
          });
        }
        const appLabel =
          detectAvailableExternalApps().find((a) => a.id === input.appId)?.label ?? input.appId;
        return { ok: true, message: `已在 ${appLabel} 中打开工作目录` };
      } catch (err) {
        return {
          ok: false,
          message: `打开失败：${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }
  );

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
    'relay:listWorkspaceFiles',
    async (_e, input: { workspaceId: string; requirementId?: string | null }) => {
      const orch = await initOrchestrator();
      if (!hubClient.isActive() && input.requirementId) {
        try {
          const { requirement } = orch.getRequirementDetail(input.requirementId);
          if (requirement.worktreePath && fs.existsSync(requirement.worktreePath)) {
            return listWorkspaceFiles(requirement.worktreePath);
          }
        } catch {
          // fall back to workspace root
        }
      }
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      return listWorkspaceFiles(repoPath);
    }
  );

  ipcMain.handle(
    'relay:inspectTraceFile',
    async (
      _e,
      input: { workspaceId?: string | null; requirementId?: string | null; filePath: string }
    ) => {
      const rawPath = String(input?.filePath ?? '').trim();
      if (!rawPath) {
        return { ok: false, displayPath: '', error: '文件路径为空' };
      }

      const orch = await initOrchestrator();
      const repoPath = await resolveWorkspaceRepo(input.workspaceId ?? '');
      let workingDir = repoPath;

      if (input.requirementId) {
        if (!hubClient.isActive()) {
          try {
            const { requirement } = orch.getRequirementDetail(input.requirementId);
            if (requirement.worktreePath && fs.existsSync(requirement.worktreePath)) {
              workingDir = requirement.worktreePath;
            }
          } catch {
            // fall back to repoPath
          }
        } else {
          const candidateWorktree = path.join(repoPath, '.relay-worktrees', input.requirementId);
          if (fs.existsSync(candidateWorktree)) {
            workingDir = candidateWorktree;
          }
        }
      }

      const kiteHomeRoot = path.join(os.homedir(), '.kite');
      const expandedInput = rawPath.startsWith('~/')
        ? path.join(os.homedir(), rawPath.slice(2))
        : rawPath;

      let resolved: string | null = null;
      let gitRoot: string | null = null;
      let relToGit: string | null = null;

      const tryResolveUnder = (root: string, candidate: string): string | null => {
        try {
          if (!root || !fs.existsSync(root)) return null;
          const rel = path.isAbsolute(candidate) ? path.relative(root, candidate) : candidate;
          if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
          return resolveSafePath(root, rel);
        } catch {
          return null;
        }
      };

      resolved =
        tryResolveUnder(workingDir, expandedInput) ??
        (workingDir !== repoPath ? tryResolveUnder(repoPath, expandedInput) : null);

      if (resolved) {
        gitRoot = fs.existsSync(workingDir) && resolved.startsWith(path.resolve(workingDir))
          ? workingDir
          : repoPath;
        relToGit = path.relative(gitRoot, resolved);
      } else {
        resolved = tryResolveUnder(kiteHomeRoot, expandedInput);
      }

      if (!resolved) {
        return {
          ok: false,
          displayPath: rawPath,
          error: '仅支持预览当前工作区、需求 Worktree 或 ~/.kite 下的文件',
        };
      }

      if (!fs.existsSync(resolved)) {
        return {
          ok: false,
          displayPath: relToGit || rawPath,
          resolvedPath: resolved,
          error: '文件在当前工作区中不存在（可能已被删除或位于远端同事机器）',
        };
      }

      const stat = fs.statSync(resolved);
      if (!stat.isFile()) {
        return {
          ok: false,
          displayPath: relToGit || rawPath,
          resolvedPath: resolved,
          error: '目标路径是目录而非文件',
        };
      }

      const MAX_PREVIEW_CHARS = 120_000;
      const rawContent = fs.readFileSync(resolved, 'utf-8');
      const totalLines = rawContent.length === 0 ? 0 : rawContent.split(/\r?\n/).length;
      const truncated = rawContent.length > MAX_PREVIEW_CHARS;
      const content = truncated ? rawContent.slice(0, MAX_PREVIEW_CHARS) : rawContent;

      let gitDiff = '';
      if (gitRoot && relToGit && !relToGit.startsWith('..')) {
        try {
          const execFileAsync = promisify(execFile);
          const { stdout } = await execFileAsync(
            'git',
            ['diff', 'HEAD', '--', relToGit],
            { cwd: gitRoot, timeout: 2500, maxBuffer: 2 * 1024 * 1024 }
          );
          gitDiff = stdout.trim();
          if (!gitDiff) {
            const { stdout: lastCommitDiff } = await execFileAsync(
              'git',
              ['diff', 'HEAD~1', 'HEAD', '--', relToGit],
              { cwd: gitRoot, timeout: 2500, maxBuffer: 2 * 1024 * 1024 }
            ).catch(() => ({ stdout: '' }));
            gitDiff = lastCommitDiff.trim();
          }
        } catch {
          // Non-git folder or untracked file; synthetic step diff handles preview
        }
      }

      return {
        ok: true,
        displayPath: relToGit || rawPath,
        resolvedPath: resolved,
        content,
        totalLines,
        truncated,
        ...(gitDiff ? { gitDiff } : {}),
      };
    }
  );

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
      upsertSkillFile({
        repoRoot: repoPath,
        scope: input.scope ?? 'workspace',
        name: input.name,
        description: input.description,
        content: input.content,
      });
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

  ipcMain.handle(
    'relay:pickAndImportSkill',
    async (
      _e,
      input: {
        workspaceId: string;
        mode: 'directory' | 'archive';
        scope?: 'workspace' | 'global';
      }
    ) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const scope = input.scope ?? 'global';
      if (input.mode === 'directory') {
        const picked = await dialog.showOpenDialog({
          title: '选择包含 SKILL.md 的本地技能文件夹',
          properties: ['openDirectory'],
        });
        if (picked.canceled || picked.filePaths.length === 0) {
          return { imported: false, skills: loadWorkspaceSkills(repoPath) };
        }
        const saved = importSkillFromDirectory({
          sourceDir: picked.filePaths[0],
          repoRoot: repoPath,
          scope,
          overwrite: true,
        });
        return {
          imported: true,
          skillName: saved.name,
          skills: loadWorkspaceSkills(repoPath),
        };
      }
      const picked = await dialog.showOpenDialog({
        title: '选择技能压缩包 (.zip / .skill)',
        properties: ['openFile'],
        filters: [{ name: 'Skill Archive', extensions: ['zip', 'skill'] }],
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        return { imported: false, skills: loadWorkspaceSkills(repoPath) };
      }
      const saved = await importSkillFromArchive({
        archivePath: picked.filePaths[0],
        repoRoot: repoPath,
        scope,
        overwrite: true,
      });
      return {
        imported: true,
        skillName: saved.name,
        skills: loadWorkspaceSkills(repoPath),
      };
    }
  );

  ipcMain.handle(
    'relay:importSkillFromUrl',
    async (
      _e,
      input: {
        workspaceId: string;
        url: string;
        scope?: 'workspace' | 'global';
      }
    ) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const saved = await importSkillFromUrl({
        url: input.url,
        repoRoot: repoPath,
        scope: input.scope ?? 'global',
        overwrite: true,
      });
      return {
        skillName: saved.name,
        skills: loadWorkspaceSkills(repoPath),
      };
    }
  );

  ipcMain.handle(
    'relay:refreshWorkspaceSkill',
    async (_e, input: { workspaceId: string; filePath: string }) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const saved = await refreshImportedSkill({
        filePath: input.filePath,
        repoRoot: repoPath,
      });
      return {
        skillName: saved.name,
        skills: loadWorkspaceSkills(repoPath),
      };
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
        scope?: 'workspace' | 'global';
        transport: 'stdio' | 'http';
        command?: string;
        args?: string[];
        env?: Record<string, string>;
        url?: string;
        headers?: Record<string, string>;
      }
    ) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const saved = upsertMcpServerConfig({
        repoRoot: repoPath,
        scope: input.scope ?? 'workspace',
        name: input.name,
        transport: input.transport,
        command: input.command,
        args: input.args,
        env: input.env,
        url: input.url,
        headers: input.headers,
      });
      await sharedMcpConnectionPool.evictServer(saved.name);
      await sharedMcpConnectionPool.closeWorkspace(repoPath);
      return loadWorkspaceMcpConfigs(repoPath);
    }
  );

  ipcMain.handle(
    'relay:deleteWorkspaceMcpServer',
    async (
      _e,
      input: {
        workspaceId: string;
        name: string;
        scope?: 'workspace' | 'global';
        sourceFile?: string;
      }
    ) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const scope =
        input.scope ?? (input.sourceFile === GLOBAL_MCP_SOURCE_FILE ? 'global' : 'workspace');
      deleteMcpServerConfig({
        repoRoot: repoPath,
        scope,
        name: input.name,
      });
      await sharedMcpConnectionPool.evictServer(input.name);
      await sharedMcpConnectionPool.closeWorkspace(repoPath);
      return loadWorkspaceMcpConfigs(repoPath);
    }
  );

  ipcMain.handle('relay:listStarterTemplates', async () => listStarterTemplates());

  ipcMain.handle(
    'relay:applyStarterTemplate',
    async (
      _e,
      input: { workspaceId: string; templateId: StarterTemplateId; overwrite?: boolean }
    ) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      return applyStarterTemplate(repoPath, input.templateId, { overwrite: input.overwrite });
    }
  );

  ipcMain.handle(
    'relay:testMcpServer',
    async (_e, input: { workspaceId: string; name: string; sourceFile?: string }) => {
      const repoPath = await resolveWorkspaceRepo(input.workspaceId);
      const configs = loadWorkspaceMcpConfigs(repoPath);
      const target = configs.find(
        (c) =>
          c.name === input.name &&
          isTrustedMcpSourceFile(c.sourceFile) &&
          (!input.sourceFile || c.sourceFile === input.sourceFile)
      );
      if (!target) {
        return {
          ok: false,
          tools: [],
          error: '仅支持测试 .kite/mcp.json 或 ~/.kite/mcp.json 中声明的受信任 MCP 服务',
        };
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
  ipcMain.handle('relay:restoreHubSession', async () => hubClient.restoreFromDisk());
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
      return status;
    }
  );
  ipcMain.handle(
    'relay:hubLogin',
    async (_e, input: { serverUrl: string; email: string; password: string }) => {
      const status = await hubClient.login(input);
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
  ipcMain.handle('relay:declineDispatchedTask', async (_e, envelope: TaskDispatchEnvelope) => {
    const status = hubClient.getStatus();
    const name = status.user?.name ?? envelope.targetActorName;
    await hubClient.request('POST', `/api/requirements/${encodeURIComponent(envelope.requirementId)}/runner-result`, {
      content: `「${name}」没有接这个任务，不会在本机执行，请重新安排。`,
      dispatchId: envelope.dispatchId,
      failed: true,
      twinPayload: {
        isTwin: true,
        twinOwnerName: name,
        twinMode: envelope.twinMode,
        twinIntent: envelope.intent,
        suggestedWorkflow: envelope.suggestedWorkflow,
        intentReason: '本人拒绝',
      },
    });
  });
  ipcMain.handle('relay:hubLogout', async () => hubClient.logout());

  // ── Online Auto-Update IPCs (GitHub Releases) ──
  ipcMain.handle('relay:getUpdateState', async () => updater.getState());
  ipcMain.handle('relay:checkForUpdates', async () => updater.checkForUpdates());
  ipcMain.handle('relay:downloadAndInstallUpdate', async () => updater.downloadAndInstall());
  ipcMain.handle('relay:openReleasesPage', async () => updater.openReleasesPage());
}

app.setName('Kite');
if (process.platform === 'win32') app.setAppUserModelId('com.kite.workspace');

app.whenReady().then(async () => {
  await initOrchestrator();
  await hubClient.restoreAtStartup();
  registerIpcHandlers();
  createWindow();

  // Check GitHub Releases silently 5s after launch
  setTimeout(() => {
    void updater.checkForUpdates();
  }, 5000).unref?.();

  setInterval(() => void reportTrackedBranches(), 120_000).unref?.();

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

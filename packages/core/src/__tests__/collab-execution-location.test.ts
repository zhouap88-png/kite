import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator, RemoteDispatchClosedError } from '../orchestrator.js';
import { formatExecutedBy, normalizeRemoteUrl, readExecutedBy, restrictToHubReadOnly, sameRemote } from '../execution-owner.js';
import { createRemoteDispatchBridge } from '../runtime/remote-dispatch-bridge.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import type { AgentRuntime, BranchReport, InternalRuntimeChunk, RuntimeEvent, TaskDispatchEnvelope, TwinMessagePayload } from '../types.js';

const tmpDirs: string[] = [];
function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf-8' }).trim();
}

/** A bare "origin" plus one clone with an initial commit on main. */
function makeRemoteAndClone(): { remote: string; clone: string } {
  const remote = tmp('kite-remote-');
  git(remote, 'init', '--bare', '--initial-branch=main');
  const clone = tmp('kite-clone-');
  git(clone, 'init', '--initial-branch=main');
  git(clone, 'config', 'user.email', 't@example.com');
  git(clone, 'config', 'user.name', 'T');
  fs.writeFileSync(path.join(clone, 'a.txt'), 'one\n');
  git(clone, 'add', '.');
  git(clone, 'commit', '-m', 'init');
  git(clone, 'remote', 'add', 'origin', remote);
  git(clone, 'push', '-u', 'origin', 'main');
  return { remote, clone };
}

const waitFor = async (predicate: () => boolean, timeoutMs = 2000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

function textRuntime(text: string, calls: { count: number }): AgentRuntime {
  return {
    type: 'native',
    async *run(): AsyncGenerator<InternalRuntimeChunk> {
      calls.count += 1;
      yield { type: 'text_delta', text };
    },
  };
}

function injectRuntime(orch: RelayOrchestrator, runtime: AgentRuntime): void {
  (orch as unknown as { runtimes: Map<string, AgentRuntime> }).runtimes.set('native', runtime);
}

async function setupHub() {
  const db = await RelayDatabase.open(null);
  const orch = new RelayOrchestrator(db);
  orch.setExecutionLocation('hub');
  const calls = { count: 0 };
  injectRuntime(orch, textRuntime('方案如下', calls));
  const events: RuntimeEvent[] = [];
  orch.onEvent((e) => events.push(e));
  const actor = db.upsertActor({
    id: 'actor_emp_xiaoliu',
    name: '小六子',
    kind: 'human_feishu',
    roleKey: null,
    avatar: '小六',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: null,
    allowedTools: [],
    skillsPaths: [],
    externalId: 'xl@example.com',
  });
  db.createHubUser({
    email: 'xl@example.com',
    name: '小六子',
    roleTitle: '研发',
    passwordHash: 'x',
    actorId: actor.id,
  });
  const ws = await orch.createWorkspace({
    name: 'kite',
    repoPath: tmp('kite-hub-ws-'),
    remoteUrl: 'git@gitlab.example.com:ai/kite.git',
  });
  const req = await orch.createRequirement({
    workspaceId: ws.id,
    title: 'Add export button',
    workflowTier: 'lite',
    autoStartClarify: false,
  });
  return { db, orch, calls, events, owner: actor, ws, req };
}

describe('remote identity helpers', () => {
  it('treats ssh, https and scp forms of the same repo as one remote', () => {
    expect(normalizeRemoteUrl('git@gitlab.example.com:ai/kite.git')).toBe('gitlab.example.com/ai/kite');
    expect(sameRemote('git@GitLab.example.com:ai/kite.git', 'https://u@gitlab.example.com/ai/kite')).toBe(true);
    expect(sameRemote('ssh://git@gitlab.example.com:2222/ai/kite.git', 'https://gitlab.example.com/ai/kite/')).toBe(true);
    expect(sameRemote('git@gitlab.example.com:ai/kite.git', 'git@gitlab.example.com:ai/other.git')).toBe(false);
    expect(sameRemote(null, null)).toBe(false);
  });

  it('labels who ran an AI message, in which mode, and where', () => {
    expect(formatExecutedBy({ ownerActorId: 'a', ownerName: '我', mode: 'dev', location: 'host:mac-1' })).toBe(
      '我的 AI · 研发模式 · mac-1 本机'
    );
    expect(formatExecutedBy({ ownerActorId: 'a', ownerName: '小王', mode: 'arch', location: 'hub' })).toBe(
      '小王 的 AI · 架构师模式 · Hub'
    );
  });
});

describe('Hub never writes code (P0-2)', () => {
  it('@研发 on the Hub dispatches to the online owner with the pushed baseline instead of running a runtime', async () => {
    const { db, orch, calls, events, owner, req } = await setupHub();
    orch.setActorPresence(owner.id, 'online');

    await orch.sendHumanMessage({
      requirementId: req.id,
      content: '@研发 实现导出按钮',
      actorId: owner.id,
      baseline: { branch: 'main', commit: 'abc1234def' },
    });
    await waitFor(() => events.some((e) => e.type === 'task_dispatch'));

    const envelope = (events.find((e) => e.type === 'task_dispatch') as { envelope: TaskDispatchEnvelope }).envelope;
    expect(envelope).toMatchObject({
      targetActorId: owner.id,
      mode: 'dev',
      autoStart: true,
      repoRemoteUrl: 'git@gitlab.example.com:ai/kite.git',
      baseBranch: 'main',
      baseCommit: 'abc1234def',
      triggerText: '@研发 实现导出按钮',
    });
    expect(calls.count).toBe(0);
    const dispatch = db.listRemoteDispatches({ requirementId: req.id })[0];
    expect(dispatch).toMatchObject({ status: 'running', ownerActorId: owner.id, modeActorId: 'actor_dev' });
    const runs = db.listAgentRuns(req.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ actorId: 'actor_dev', status: 'running', id: dispatch.runId });
    expect(envelope).toMatchObject({ dispatchId: dispatch.id, hubRunId: dispatch.runId, modeActorId: 'actor_dev' });
    expect(db.getRequirement(req.id)?.status).toBe('running');
  });

  it('an offline owner gets a waiting notice and nothing runs on the Hub', async () => {
    const { db, orch, calls, events, owner, req } = await setupHub();
    orch.setActorPresence(owner.id, 'offline');

    await orch.sendHumanMessage({ requirementId: req.id, content: '@研发 实现导出按钮', actorId: owner.id });
    await waitFor(() => db.getRequirement(req.id)?.status === 'waiting_human');

    expect(events.some((e) => e.type === 'task_dispatch')).toBe(false);
    expect(calls.count).toBe(0);
    expect(db.listMessages(req.id).some((m) => m.content.includes('当前离线'))).toBe(true);
    expect(db.listRemoteDispatches({ requirementId: req.id })[0]?.status).toBe('queued');

    orch.setActorPresence(owner.id, 'online');
    expect(await orch.flushQueuedDispatches(owner.id)).toBe(1);
    const envelope = (events.find((e) => e.type === 'task_dispatch') as { envelope: TaskDispatchEnvelope }).envelope;
    expect(envelope).toMatchObject({ targetActorId: owner.id, autoStart: true });
    expect(db.listRemoteDispatches({ requirementId: req.id })[0]?.status).toBe('running');
    expect(await orch.flushQueuedDispatches(owner.id)).toBe(0);
    expect(calls.count).toBe(0);
  });

  it('read-only modes still run on the Hub and are labelled with the initiator and Hub location', async () => {
    const { db, orch, calls, owner, req } = await setupHub();
    orch.setActorPresence(owner.id, 'online');

    await orch.sendHumanMessage({ requirementId: req.id, content: '@架构师 出个方案', actorId: owner.id });
    await waitFor(() => db.listMessages(req.id).some((m) => m.content === '方案如下'));

    expect(calls.count).toBe(1);
    const reply = db.listMessages(req.id).find((m) => m.content === '方案如下')!;
    expect(readExecutedBy(reply.payload)).toEqual({
      ownerActorId: owner.id,
      ownerName: '小六子',
      mode: 'arch',
      location: 'hub',
    });
  });

  it('single-machine mode labels AI messages as my AI on this host (P0-5)', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    injectRuntime(orch, textRuntime('改好了', { count: 0 }));
    const ws = await orch.createWorkspace({ name: 'solo', repoPath: tmp('kite-solo-') });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: 'fix typo',
      workflowTier: 'lite',
      autoStartClarify: false,
    });
    await orch.sendHumanMessage({ requirementId: req.id, content: '@研发 改一下' });
    await waitFor(() => db.listMessages(req.id).some((m) => m.content === '改好了'));

    const reply = db.listMessages(req.id).find((m) => m.content === '改好了')!;
    expect(readExecutedBy(reply.payload)).toMatchObject({
      ownerName: '我',
      mode: 'dev',
      location: `host:${os.hostname()}`,
    });
  });
});

describe('repo identity and baseline (P0-3 / P0-3b / P0-4)', () => {
  it('createWorkspace records origin so other machines can find the same repo', async () => {
    const { remote, clone } = makeRemoteAndClone();
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const ws = await orch.createWorkspace({ name: 'kite', repoPath: clone });
    expect(ws.remoteUrl).toBe(remote);
    expect(db.getWorkspace(ws.id)?.remoteUrl).toBe(remote);
  });

  it('checkBranchPushed blocks unpushed commits and passes once pushed', async () => {
    const { clone } = makeRemoteAndClone();
    const wm = new WorktreeManager();
    git(clone, 'checkout', '-b', 'req/req-1-export');
    fs.writeFileSync(path.join(clone, 'b.txt'), 'two\n');
    git(clone, 'add', '.');
    git(clone, 'commit', '-m', 'wip');

    const notOnRemote = await wm.checkBranchPushed(clone, 'req/req-1-export');
    expect(notOnRemote.pushed).toBe(false);
    expect(notOnRemote.reason).toContain('远程还没有分支');

    git(clone, 'push', '-u', 'origin', 'req/req-1-export');
    fs.writeFileSync(path.join(clone, 'c.txt'), 'three\n');
    git(clone, 'add', '.');
    git(clone, 'commit', '-m', 'wip2');
    const ahead = await wm.checkBranchPushed(clone, 'req/req-1-export');
    expect(ahead).toMatchObject({ pushed: false });
    expect(ahead.reason).toContain('1 个提交还没推送');

    git(clone, 'push');
    const pushed = await wm.checkBranchPushed(clone, 'req/req-1-export');
    expect(pushed).toEqual({ pushed: true, commit: git(clone, 'rev-parse', 'HEAD') });
  });

  it('receiver builds an isolated worktree at the sender baseline and leaves the main worktree clean', async () => {
    const { remote, clone: sender } = makeRemoteAndClone();
    fs.writeFileSync(path.join(sender, 'a.txt'), 'two\n');
    git(sender, 'commit', '-am', 'second');
    git(sender, 'push');
    const baseCommit = git(sender, 'rev-parse', 'HEAD');

    const receiverParent = tmp('kite-recv-');
    git(receiverParent, 'clone', remote, 'kite');
    const receiver = path.join(receiverParent, 'kite');
    git(receiver, 'reset', '--hard', 'HEAD~1');

    const wm = new WorktreeManager();
    const info = await wm.prepareDispatchWorktree({
      repoPath: receiver,
      requirementId: 'REQ-7',
      title: 'Add export button',
      baseBranch: 'main',
      baseCommit,
    });

    expect(info.worktreePath).toBe(path.join(receiver, '.relay-worktrees', 'req-7'));
    expect(info.branchName).toBe('req/req-7-add-export-button');
    expect(info.headCommit).toBe(baseCommit);
    expect(git(receiver, 'status', '--porcelain')).toBe('');
  });

  it('a baseline commit missing from the remote is reported instead of silently using stale code', async () => {
    const { clone } = makeRemoteAndClone();
    const wm = new WorktreeManager();
    await expect(
      wm.prepareDispatchWorktree({
        repoPath: clone,
        requirementId: 'REQ-8',
        title: 'x',
        baseBranch: 'main',
        baseCommit: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
      })
    ).rejects.toThrow(/找不到基线提交/);
  });
});

async function runningDispatch() {
  const hub = await setupHub();
  hub.orch.setActorPresence(hub.owner.id, 'online');
  hub.db.createSpecVersion({
    requirementId: hub.req.id,
    contentMd: '# 导出按钮',
    acChecklist: [{ id: 'AC-1', text: '能导出 CSV', status: 'todo' }],
    authorActorId: 'actor_arch',
    changeSummary: 'init',
  });
  await hub.orch.sendHumanMessage({ requirementId: hub.req.id, content: '@研发 实现导出按钮', actorId: hub.owner.id });
  await waitFor(() => hub.events.some((e) => e.type === 'task_dispatch'));
  const dispatch = hub.db.listRemoteDispatches({ requirementId: hub.req.id })[0];
  return { ...hub, dispatch };
}

const TWIN: TwinMessagePayload = {
  isTwin: true,
  twinOwnerName: '小六子',
  twinMode: 'autopilot',
  twinIntent: 'task_delegate',
  suggestedWorkflow: 'code_build',
  intentReason: 'dispatch',
};

function cleanReport(requirementId: string, ownerActorId: string, patch: Partial<BranchReport> = {}): Omit<BranchReport, 'updatedAt'> {
  return {
    requirementId,
    ownerActorId,
    ownerName: '小六子',
    host: 'mac-xl',
    branchName: 'req/req-1-add-export-button',
    baseCommit: 'base0000',
    localHead: 'head1111',
    remoteHead: 'head1111',
    unpushedCount: 0,
    dirtyCount: 0,
    merged: false,
    diffStat: ' export.ts | 3 +++',
    diff: '+export const exportCsv = () => {};',
    ...patch,
  };
}

describe('local execution is recorded on the Hub (P1)', () => {
  it('streams the owner-machine trace into the Hub run and records tool traces', async () => {
    const { db, orch, events, dispatch, req } = await runningDispatch();
    orch.recordRemoteRunEvents(dispatch.id, [
      { type: 'text_delta', text: '开始改 ' },
      { type: 'tool_call', callId: 'c1', toolName: 'read_file', args: { path: 'export.ts' } },
      { type: 'tool_result', callId: 'c1', toolName: 'read_file', result: 'file body' },
    ]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'text_delta', runId: dispatch.runId, text: '开始改 ' }));
    const trace = db.listMessages(req.id).find((m) => m.msgType === 'tool_trace');
    expect(trace?.actorId).toBe('actor_dev');
    expect(trace?.payload).toMatchObject({ toolName: 'read_file', args: { path: 'export.ts' } });
  });

  it('check_ac_item from the owner machine updates the Hub spec', async () => {
    const { db, orch, dispatch, req } = await runningDispatch();
    await orch.applyRemoteTool(dispatch.id, 'check_ac_item', { acId: 'AC-1', status: 'passed', evidence: 'pnpm test 通过' });
    expect(db.getLatestSpec(req.id)?.acChecklist[0]).toMatchObject({ id: 'AC-1', status: 'passed' });
  });

  it('build → verify handoff is blocked until the uploaded branch report shows everything pushed', async () => {
    const { db, orch, dispatch, req, owner } = await runningDispatch();
    db.updateRequirement(req.id, { stage: 'build' });
    const handoff = { toRole: 'reviewer', toStage: 'verify', summary: '导出按钮完成', artifacts: [], openRisks: [] };

    const noReport = (await orch.applyRemoteTool(dispatch.id, 'handoff_baton', handoff)) as { ok: boolean; output?: string };
    expect(noReport).toMatchObject({ ok: false, gateBlocked: true });
    expect(noReport.output).toContain('还没有上传');

    orch.recordBranchReport(cleanReport(req.id, owner.id, { localHead: 'head2222', unpushedCount: 1 }));
    const unpushed = (await orch.applyRemoteTool(dispatch.id, 'handoff_baton', handoff)) as { ok: boolean; output?: string };
    expect(unpushed).toMatchObject({ ok: false, gateBlocked: true });
    expect(unpushed.output).toContain('1 个提交还没推送');
    expect(db.getRequirement(req.id)?.stage).toBe('build');

    orch.recordBranchReport(cleanReport(req.id, owner.id));
    const passed = await orch.applyRemoteTool(dispatch.id, 'handoff_baton', handoff);
    expect(passed).toMatchObject({ ok: true });
    expect(db.getRequirement(req.id)?.stage).toBe('verify');
    expect(db.getRequirement(req.id)?.branchName).toBe('req/req-1-add-export-button');
  });

  it('stopping on the Hub cancels the dispatch so the owner machine is told to stop', async () => {
    const { db, orch, dispatch, req, owner } = await runningDispatch();
    expect(orch.interruptRun(req.id)).toBe(true);
    expect(db.getRemoteDispatch(dispatch.id)?.status).toBe('cancelled');
    expect(db.listAgentRuns(req.id)[0]?.status).toBe('interrupted');

    await expect(orch.applyRemoteTool(dispatch.id, 'check_ac_item', { acId: 'AC-1', status: 'passed', evidence: '' })).rejects.toBeInstanceOf(
      RemoteDispatchClosedError
    );
    expect(() => orch.recordRemoteRunEvents(dispatch.id, [{ type: 'text_delta', text: 'x' }])).toThrow(RemoteDispatchClosedError);
    expect(() =>
      orch.recordRemoteRunnerResult(req.id, {
        actorId: owner.id,
        content: '做完了',
        dispatchId: dispatch.id,
        twinPayload: TWIN,
      })
    ).toThrow(RemoteDispatchClosedError);
  });

  it('the runner result finishes the Hub run once and closes the dispatch', async () => {
    const { db, orch, dispatch, req, owner } = await runningDispatch();
    const twinPayload = TWIN;
    orch.recordRemoteRunnerResult(req.id, { actorId: owner.id, content: '做完了', dispatchId: dispatch.id, twinPayload });
    expect(db.getRemoteDispatch(dispatch.id)?.status).toBe('done');
    expect(db.listAgentRuns(req.id)[0]?.status).toBe('completed');
    expect(db.listMessages(req.id).find((m) => m.content === '做完了')?.actorId).toBe('actor_dev');
    expect(() =>
      orch.recordRemoteRunnerResult(req.id, { actorId: owner.id, content: '又来', dispatchId: dispatch.id, twinPayload })
    ).toThrow(RemoteDispatchClosedError);
  });
});

describe('Hub modes are read-only (P1)', () => {
  it('strips every code-writing and shell tool from a mode that runs on the Hub', () => {
    const restricted = restrictToHubReadOnly({
      allowedTools: ['read_file', 'grep_search', 'write_file', 'edit_file', 'run_command', 'git_diff', 'check_ac_item'],
    });
    expect(restricted.allowedTools).not.toContain('write_file');
    expect(restricted.allowedTools).not.toContain('edit_file');
    expect(restricted.allowedTools).not.toContain('run_command');
    expect(restricted.allowedTools).toEqual(expect.arrayContaining(['read_file', 'grep_search', 'git_diff']));
  });

  it('review on the Hub reads the diff uploaded from the owner machine, including unpushed work', async () => {
    const { orch, req, owner } = await setupHub();
    const readDiff = () => (orch as unknown as { readUploadedDiff: (id: string) => string }).readUploadedDiff(req.id);
    expect(readDiff()).toContain('还没有上传');
    orch.recordBranchReport(cleanReport(req.id, owner.id, { localHead: 'head2222', unpushedCount: 2, dirtyCount: 1 }));
    const diff = readDiff();
    expect(diff).toContain('req/req-1-add-export-button');
    expect(diff).toContain('2 个提交未推送');
    expect(diff).toContain('+export const exportCsv');
  });
});

describe('requirement branch on the owner machine (P1)', () => {
  it('the Hub read-only mirror follows the pushed requirement branch and falls back to the default branch', async () => {
    const { remote, clone } = makeRemoteAndClone();
    const wm = new WorktreeManager();
    const mirrorsRoot = tmp('kite-mirrors-');
    const mirror = () =>
      wm.ensureReadOnlyMirror({ mirrorsRoot, remoteUrl: remote, mirrorKey: 'kite', checkoutKey: 'REQ-12', refs: ['req/req-12-x', 'main'] });

    const before = await mirror();
    expect(before).toMatchObject({ ref: 'main', commit: git(clone, 'rev-parse', 'main') });

    git(clone, 'checkout', '-b', 'req/req-12-x');
    fs.writeFileSync(path.join(clone, 'x.txt'), 'x\n');
    git(clone, 'add', '.');
    git(clone, 'commit', '-m', 'x');
    git(clone, 'push', '-u', 'origin', 'req/req-12-x');

    const after = await mirror();
    expect(after).toMatchObject({ ref: 'req/req-12-x', commit: git(clone, 'rev-parse', 'HEAD'), path: before.path });
    expect(fs.readFileSync(path.join(after.path, 'x.txt'), 'utf-8')).toBe('x\n');
  });
  it('commitAndPush commits everything and leaves the remote branch equal to local HEAD; the report then shows it clean', async () => {
    const { remote, clone } = makeRemoteAndClone();
    const wm = new WorktreeManager();
    const info = await wm.prepareDispatchWorktree({ repoPath: clone, requirementId: 'REQ-9', title: 'export', baseBranch: 'main' });
    git(info.worktreePath, 'config', 'user.email', 't@example.com');
    git(info.worktreePath, 'config', 'user.name', 'T');
    fs.writeFileSync(path.join(info.worktreePath, 'export.ts'), 'export const x = 1;\n');

    const before = await wm.collectBranchReport(info.worktreePath, info.branchName, 'main');
    expect(before).toMatchObject({ remoteHead: null, dirtyCount: 1 });
    expect(before.diffStat).toContain('export.ts');

    const pushed = await wm.commitAndPush(info.worktreePath, info.branchName, 'REQ-9: export');
    expect(pushed).toMatchObject({ ok: true, committed: true });
    expect(git(remote, 'rev-parse', info.branchName)).toBe(git(info.worktreePath, 'rev-parse', 'HEAD'));

    const after = await wm.collectBranchReport(info.worktreePath, info.branchName, 'main');
    expect(after).toMatchObject({ unpushedCount: 0, dirtyCount: 0, merged: false });
    expect(after.remoteHead).toBe(after.localHead);
    expect(after.diff).toContain('export const x = 1');

    const second = await wm.prepareDispatchWorktree({
      repoPath: tmpCloneOf(remote),
      requirementId: 'REQ-9',
      title: 'export',
      baseBranch: 'main',
      requirementBranch: info.branchName,
    });
    expect(second.continuedFromRemote).toBe(true);
    expect(second.headCommit).toBe(after.localHead);
  });

  it('the bridge blocks the handoff when pushing the requirement branch fails and never tells the Hub it handed off', async () => {
    const { clone } = makeRemoteAndClone();
    const wm = new WorktreeManager();
    const info = await wm.prepareDispatchWorktree({ repoPath: clone, requirementId: 'REQ-10', title: 'x', baseBranch: 'main' });
    git(clone, 'remote', 'set-url', 'origin', path.join(os.tmpdir(), 'kite-missing-remote-does-not-exist'));

    const calls: Array<{ method: string; endpoint: string }> = [];
    const bridge = createRemoteDispatchBridge({
      requirementId: 'REQ-10',
      dispatchId: 'disp_1',
      stage: 'design',
      host: 'mac-xl',
      request: async <T,>(method: 'POST' | 'PUT', endpoint: string) => {
        calls.push({ method, endpoint });
        return { result: null } as T;
      },
      code: { repoRoot: clone, workDir: info.worktreePath, branchName: info.branchName, defaultBranch: 'main' },
      isClosedError: () => false,
      onClosed: () => {},
    });
    const res = await bridge.callbacks.handoffBaton({
      toRole: 'dev',
      toStage: 'build',
      summary: '方案定了',
      artifacts: [],
      openRisks: [],
    });
    expect(res).toMatchObject({ ok: false, gateBlocked: true });
    expect(calls.some((c) => c.endpoint.endsWith('/remote-tool'))).toBe(false);
  });

  it('the bridge forwards Hub-record tools and stops once the Hub says the dispatch is closed', async () => {
    let closedCalls = 0;
    const sent: unknown[] = [];
    const bridge = createRemoteDispatchBridge({
      requirementId: 'REQ-11',
      dispatchId: 'disp_2',
      stage: 'build',
      host: 'mac-xl',
      request: async <T,>(_method: 'POST' | 'PUT', endpoint: string, body: unknown) => {
        sent.push({ endpoint, body });
        if ((body as { toolName?: string }).toolName === 'attach_evidence') throw Object.assign(new Error('closed'), { status: 409 });
        return { result: { ok: true } } as T;
      },
      code: null,
      isClosedError: (err) => (err as { status?: number }).status === 409,
      onClosed: () => {
        closedCalls += 1;
      },
      flushIntervalMs: 1,
    });
    bridge.forward({ type: 'text_delta', text: 'a' });
    bridge.forward({ type: 'text_delta', text: 'b' });
    await bridge.callbacks.checkAcItem({ acId: 'AC-1', status: 'passed', evidence: 'ok' });
    expect(sent[0]).toEqual({ endpoint: '/api/requirements/REQ-11/remote-events', body: { dispatchId: 'disp_2', events: [{ type: 'text_delta', text: 'ab' }] } });
    expect(sent[1]).toMatchObject({ endpoint: '/api/requirements/REQ-11/remote-tool', body: { toolName: 'check_ac_item' } });

    await expect(bridge.callbacks.attachEvidence({ acId: 'AC-1', kind: 'test_log', title: 't', content: 'c' })).rejects.toThrow();
    expect(bridge.isClosed()).toBe(true);
    await expect(bridge.callbacks.checkAcItem({ acId: 'AC-1', status: 'passed', evidence: 'ok' })).rejects.toThrow(/派发已结束/);
    expect(closedCalls).toBe(1);
  });
});

function tmpCloneOf(remote: string): string {
  const parent = tmp('kite-second-');
  git(parent, 'clone', '--quiet', remote, 'repo');
  return path.join(parent, 'repo');
}

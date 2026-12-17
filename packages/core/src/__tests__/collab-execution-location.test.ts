import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { formatExecutedBy, normalizeRemoteUrl, readExecutedBy, sameRemote } from '../execution-owner.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import type { AgentRuntime, InternalRuntimeChunk, RuntimeEvent, TaskDispatchEnvelope } from '../types.js';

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
    expect(db.listAgentRuns(req.id)).toHaveLength(0);
    expect(events.some((e) => e.type === 'run_started')).toBe(false);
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

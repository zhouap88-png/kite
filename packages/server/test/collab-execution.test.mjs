import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { createKiteSyncServer } from '../dist/index.js';

async function register(base, email, name) {
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inviteCode: 'KITE-2026', email, name, password: 'password123' }),
  });
  assert.equal(res.status, 201);
  return res.json();
}

const json = (token, method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  body: body === undefined ? undefined : JSON.stringify(body),
});

test('P0-1 only Hub admins change the company model key; everyone else sees it masked', async () => {
  const hub = await createKiteSyncServer({
    dbPath: null,
    port: 0,
    inviteCode: 'KITE-2026',
    adminEmails: ['Admin@fosun.com'],
  });
  const base = `http://127.0.0.1:${hub.port}`;
  try {
    const admin = await register(base, 'admin@fosun.com', '管理员');
    const dev = await register(base, 'dev@fosun.com', '小六子');

    const denied = await fetch(
      `${base}/api/settings`,
      json(dev.token, 'PATCH', { provider: 'openai_compatible', apiKey: 'sk-personal-leak' })
    );
    assert.equal(denied.status, 403);
    assert.notEqual(hub.orchestrator.getSettings().apiKey, 'sk-personal-leak');

    const saved = await fetch(
      `${base}/api/settings`,
      json(admin.token, 'PATCH', {
        provider: 'openai_compatible',
        apiKey: 'sk-company',
        modelProfiles: [
          { id: 'p1', name: 'company', provider: 'openai_compatible', modelId: 'm', apiKey: 'sk-profile', baseUrl: '' },
        ],
      })
    );
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).apiKey, 'sk-company');

    const seenByDev = await (await fetch(`${base}/api/settings`, json(dev.token, 'GET'))).json();
    assert.equal(seenByDev.apiKey, '********');
    assert.equal(seenByDev.modelProfiles[0].apiKey, '********');
    assert.equal(seenByDev.provider, 'openai_compatible');
  } finally {
    await hub.close();
  }
});

test('P0-2/P0-3 @研发 through the Hub API dispatches with the baseline; runner-result records who ran it where', async () => {
  const hub = await createKiteSyncServer({ dbPath: null, port: 0, inviteCode: 'KITE-2026' });
  const base = `http://127.0.0.1:${hub.port}`;
  let runtimeCalls = 0;
  hub.orchestrator.runtimes.set('native', {
    type: 'native',
    async *run() {
      runtimeCalls += 1;
      yield { type: 'text_delta', text: 'should not run on the hub' };
    },
  });
  const dispatches = [];
  hub.orchestrator.onEvent((e) => {
    if (e.type === 'task_dispatch') dispatches.push(e.envelope);
  });
  try {
    const dev = await register(base, 'dev@fosun.com', '小六子');

    const wsRes = await fetch(
      `${base}/api/workspaces`,
      json(dev.token, 'POST', { name: 'kite', repoPath: os.tmpdir(), remoteUrl: 'git@gitlab.example.com:ai/kite.git' })
    );
    assert.equal(wsRes.status, 201);
    const ws = await wsRes.json();
    assert.equal(ws.remoteUrl, 'git@gitlab.example.com:ai/kite.git');

    const reqRes = await fetch(
      `${base}/api/requirements`,
      json(dev.token, 'POST', { workspaceId: ws.id, title: '导出按钮', workflowTier: 'lite', autoStartClarify: false })
    );
    const requirement = await reqRes.json();

    hub.orchestrator.setActorPresence(dev.actor.id, 'online');
    const msgRes = await fetch(
      `${base}/api/requirements/${requirement.id}/messages`,
      json(dev.token, 'POST', { content: '@研发 实现导出', baseline: { branch: 'main', commit: 'abc123' } })
    );
    assert.equal(msgRes.status, 201);

    const deadline = Date.now() + 2000;
    while (dispatches.length === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10));
    assert.equal(dispatches.length, 1);
    assert.equal(dispatches[0].targetActorId, dev.actor.id);
    assert.equal(dispatches[0].mode, 'dev');
    assert.equal(dispatches[0].baseCommit, 'abc123');
    assert.equal(runtimeCalls, 0);

    const resultRes = await fetch(
      `${base}/api/requirements/${requirement.id}/runner-result`,
      json(dev.token, 'POST', {
        content: '改好了',
        twinPayload: {
          isTwin: true,
          twinOwnerName: '小六子',
          twinMode: 'autopilot',
          twinIntent: 'task_delegate',
          suggestedWorkflow: 'code_build',
          intentReason: 'dispatch',
        },
        executedBy: { ownerActorId: 'someone-else', ownerName: '冒充', mode: 'dev', location: 'host:xl-mac' },
        branchName: 'req/req-1-dao-chu',
      })
    );
    assert.equal(resultRes.status, 201);
    const msg = await resultRes.json();
    assert.deepEqual(msg.payload.executedBy, {
      ownerActorId: dev.actor.id,
      ownerName: '小六子',
      mode: 'dev',
      location: 'host:xl-mac',
    });
    const hubBranch = hub.orchestrator.getRequirementDetail(requirement.id).requirement.branchName;
    assert.match(hubBranch, /^req\//);
    assert.equal(dispatches[0].requirementBranch, hubBranch);
    assert.equal(hub.orchestrator.getRequirementDetail(requirement.id).requirement.branchName, hubBranch);
  } finally {
    await hub.close();
  }
});

test('P1 only the dispatch owner forwards tools, trace and branch state; a dispatch stopped on the Hub answers 409', async () => {
  const hub = await createKiteSyncServer({ dbPath: null, port: 0, inviteCode: 'KITE-2026', mirrorsDir: null });
  const base = `http://127.0.0.1:${hub.port}`;
  const dispatches = [];
  hub.orchestrator.onEvent((e) => {
    if (e.type === 'task_dispatch') dispatches.push(e.envelope);
  });
  try {
    const dev = await register(base, 'dev@fosun.com', '小六子');
    const other = await register(base, 'other@fosun.com', '路人');
    const ws = await (
      await fetch(`${base}/api/workspaces`, json(dev.token, 'POST', { name: 'kite', repoPath: os.tmpdir(), remoteUrl: 'git@gitlab.example.com:ai/kite.git' }))
    ).json();
    const requirement = await (
      await fetch(`${base}/api/requirements`, json(dev.token, 'POST', { workspaceId: ws.id, title: '导出按钮', workflowTier: 'lite', autoStartClarify: false }))
    ).json();
    hub.orchestrator.setActorPresence(dev.actor.id, 'online');
    await fetch(`${base}/api/requirements/${requirement.id}/messages`, json(dev.token, 'POST', { content: '@研发 实现导出' }));
    const deadline = Date.now() + 2000;
    while (dispatches.length === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10));
    const { dispatchId } = dispatches[0];
    const url = (p) => `${base}/api/requirements/${requirement.id}/${p}`;
    const evidence = { dispatchId, toolName: 'attach_evidence', args: { acId: 'AC-1', kind: 'test_log', title: '本机测试', content: 'ok' } };

    assert.equal((await fetch(url('remote-tool'), json(other.token, 'POST', evidence))).status, 403);
    assert.equal((await fetch(url('remote-tool'), json(dev.token, 'POST', { ...evidence, toolName: 'write_file' }))).status, 400);
    const applied = await fetch(url('remote-tool'), json(dev.token, 'POST', evidence));
    assert.equal(applied.status, 200);
    assert.equal((await applied.json()).result.title, '本机测试');

    const events = await fetch(
      url('remote-events'),
      json(dev.token, 'POST', { dispatchId, events: [{ type: 'text_delta', text: '在改' }, { type: 'bogus' }] })
    );
    assert.deepEqual(await events.json(), { accepted: 1 });

    const report = { branchName: 'req/req-1-dao-chu', host: 'xl-mac', localHead: 'aaa', remoteHead: 'aaa', unpushedCount: 0, dirtyCount: 0, diff: '+x' };
    assert.equal((await fetch(url('branch-report'), json(other.token, 'PUT', report))).status, 403);
    const saved = await fetch(url('branch-report'), json(dev.token, 'PUT', { ...report, ownerName: '冒充' }));
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).ownerName, '小六子');
    const detail = await (await fetch(`${base}/api/requirements/${requirement.id}`, json(dev.token, 'GET'))).json();
    assert.equal(detail.branchReport.branchName, 'req/req-1-dao-chu');
    assert.equal(detail.requirement.branchName, 'req/req-1-dao-chu');

    assert.equal((await fetch(url('interrupt'), json(dev.token, 'POST', {}))).status, 200);
    assert.equal((await fetch(url('remote-tool'), json(dev.token, 'POST', evidence))).status, 409);
    const late = await fetch(
      url('runner-result'),
      json(dev.token, 'POST', {
        dispatchId,
        content: '做完了',
        twinPayload: { isTwin: true, twinOwnerName: '小六子', twinMode: 'autopilot' },
      })
    );
    assert.equal(late.status, 409);
    assert.equal(hub.orchestrator.getRemoteDispatch(dispatchId).status, 'cancelled');
  } finally {
    await hub.close();
  }
});

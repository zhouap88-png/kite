import test from 'node:test';
import assert from 'node:assert/strict';
import { createKiteSyncServer } from '../dist/index.js';

test('Enterprise Light Hub: invite code registration, scrypt login, roster @mention, and session revocation', async () => {
  const hub = await createKiteSyncServer({
    dbPath: null,
    port: 0,
    companyName: 'Fosun AI Studio',
    inviteCode: 'KITE-2026',
    autoSeedWorkspace: true,
  });
  const base = `http://127.0.0.1:${hub.port}`;

  try {
    // 1. Probe public auth info
    const infoRes = await fetch(`${base}/api/auth/info`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.companyName, 'Fosun AI Studio');
    assert.equal(info.inviteRequired, true);

    // 2. Unauthenticated request is rejected once inviteCode is enabled
    const unauth = await fetch(`${base}/api/workspaces`);
    assert.equal(unauth.status, 401);

    // 3. Wrong invite code is rejected
    const badInvite = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteCode: 'WRONG',
        email: 'alice@fosun.com',
        name: '张三',
        password: 'password123',
      }),
    });
    assert.equal(badInvite.status, 403);

    // 4. Register two employees (张三 & 李四)
    const regAlice = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteCode: 'KITE-2026',
        email: 'alice@fosun.com',
        name: '张三',
        roleTitle: '产品经理',
        password: 'password123',
      }),
    });
    assert.equal(regAlice.status, 201);
    const alice = await regAlice.json();
    assert.ok(alice.token);
    assert.equal(alice.user.name, '张三');
    assert.ok(alice.actor.id);

    const regBob = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteCode: 'KITE-2026',
        email: 'bob@fosun.com',
        name: '李四',
        roleTitle: '前端',
        password: 'password456',
      }),
    });
    assert.equal(regBob.status, 201);
    const bob = await regBob.json();

    // 5. Both employees automatically appear in company actors roster
    const actorsRes = await fetch(`${base}/api/actors`, {
      headers: { Authorization: `Bearer ${alice.token}` },
    });
    assert.equal(actorsRes.status, 200);
    const actors = await actorsRes.json();
    assert.ok(actors.some((a) => a.id === alice.actor.id && a.name === '张三'));
    assert.ok(actors.some((a) => a.id === bob.actor.id && a.name === '李四'));

    // 5b. Regression: SSE presence stays 'online' after GET request completes (res.on('close'), not req.on('close'))
    const sseAbort = new AbortController();
    const sseRes = await fetch(
      `${base}/api/events?actorId=${encodeURIComponent(bob.actor.id)}&token=${encodeURIComponent(bob.token)}`,
      { signal: sseAbort.signal }
    );
    assert.equal(sseRes.status, 200);
    await new Promise((r) => setTimeout(r, 80));
    const presList = await (
      await fetch(`${base}/api/presence`, {
        headers: { Authorization: `Bearer ${alice.token}` },
      })
    ).json();
    const bobPres = presList.find((p) => p.actorId === bob.actor.id);
    assert.equal(bobPres?.presence, 'online', 'Bob must remain online while SSE response is open');
    sseAbort.abort();
    await new Promise((r) => setTimeout(r, 50));

    // 6. Create shared requirement & send message with @李四 (cannot spoof actorId)
    const wsList = await (
      await fetch(`${base}/api/workspaces`, {
        headers: { Authorization: `Bearer ${alice.token}` },
      })
    ).json();
    assert.ok(wsList.length >= 1);

    const reqRes = await fetch(`${base}/api/requirements`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${alice.token}`,
      },
      body: JSON.stringify({
        workspaceId: wsList[0].id,
        title: '企业中台联调测试需求',
        autoStartClarify: false,
      }),
    });
    assert.equal(reqRes.status, 201);
    const createdReq = await reqRes.json();

    const msgRes = await fetch(`${base}/api/requirements/${createdReq.id}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${alice.token}`,
      },
      body: JSON.stringify({
        content: '@李四 请确认一下接口字段',
        actorId: bob.actor.id, // attempted spoof must be ignored
      }),
    });
    assert.equal(msgRes.status, 201);
    const msg = await msgRes.json();
    assert.equal(msg.actorId, alice.actor.id);

    // 6b. Verify Bob's AI Digital Twin responds to @李四 with intent routing & can update twin settings
    const twinPatchRes = await fetch(`${base}/api/auth/twin`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bob.token}`,
      },
      body: JSON.stringify({ twinMode: 'copilot', twinPrompt: '我是前端负责人分身' }),
    });
    assert.equal(twinPatchRes.status, 200);
    const twinPatch = await twinPatchRes.json();
    assert.equal(twinPatch.user.twinMode, 'copilot');
    assert.equal(twinPatch.user.twinPrompt, '我是前端负责人分身');

    await fetch(`${base}/api/requirements/${createdReq.id}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${alice.token}`,
      },
      body: JSON.stringify({
        content: '@李四 帮我写个需求，把自定义角色移动到设置里',
      }),
    });
    await new Promise((r) => setTimeout(r, 80));
    const detailAfterTwin = await (
      await fetch(`${base}/api/requirements/${createdReq.id}`, {
        headers: { Authorization: `Bearer ${alice.token}` },
      })
    ).json();
    const twinReply = detailAfterTwin.messages.find(
      (m) => m.payload && m.payload.isTwin === true && m.payload.suggestedWorkflow === 'spec_draft'
    );
    assert.ok(twinReply, 'Expected Bob AI Twin to auto-draft spec response for task delegation');
    assert.equal(twinReply.payload.twinOwnerName, '李四');

    // 6c. Verify Bob's local Kite Runner can push back execution results via /runner-result
    const runnerRes = await fetch(`${base}/api/requirements/${createdReq.id}/runner-result`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bob.token}`,
      },
      body: JSON.stringify({
        content: '已在李四本机完成代码修改并通过单测',
        twinPayload: {
          isTwin: true,
          twinOwnerName: '李四',
          twinMode: 'copilot',
          twinIntent: 'task_delegate',
          suggestedWorkflow: 'code_build',
          intentReason: '命中研发任务关键词',
          executedOnHost: 'bobs-macbook.local',
        },
      }),
    });
    assert.equal(runnerRes.status, 201);
    const runnerMsg = await runnerRes.json();
    assert.equal(runnerMsg.actorId, bob.actor.id);
    assert.equal(runnerMsg.payload.executedOnHost, 'bobs-macbook.local');

    // 7. Login verifies password hash & rejects wrong password
    const badLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@fosun.com', password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@fosun.com', password: 'password123' }),
    });
    assert.equal(goodLogin.status, 200);
    const secondSession = await goodLogin.json();
    assert.ok(secondSession.token);

    // 8. Logout revokes session immediately
    const logoutRes = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secondSession.token}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await fetch(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${secondSession.token}` },
    });
    assert.equal(afterLogout.status, 401);
  } finally {
    await hub.close();
  }
});

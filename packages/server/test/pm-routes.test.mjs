import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';
import { createKiteSyncServer } from '../dist/index.js';

const jsonReq = (url, method, body) =>
  fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

test('PM Hub APIs: Projects governance CRUD, Cycles sprints, Triage/Blocker PATCH & Release Notes', async () => {
  const hub = await createKiteSyncServer({ dbPath: null, port: 0 });
  try {
    const base = `http://127.0.0.1:${hub.port}`;
    const ws = await hub.orchestrator.createWorkspace({ name: 'hub-pm', repoPath: os.tmpdir() });

    // 1) Create Project with full governance metadata
    const createProjRes = await jsonReq(`${base}/api/projects`, 'POST', {
      workspaceId: ws.id,
      keyPrefix: 'kite',
      name: 'Kite 工程管理体系',
      description: 'AI 原生项目管理',
      goalMd: '全链路零阻塞',
      health: 'on_track',
      budgetUsd: 100,
    });
    assert.equal(createProjRes.status, 201);
    const proj = await createProjRes.json();
    assert.equal(proj.keyPrefix, 'KITE');
    assert.equal(proj.budgetUsd, 100);

    // 2) Update Project health & goal
    const patchProjRes = await jsonReq(`${base}/api/projects/${proj.id}`, 'PATCH', {
      health: 'at_risk',
      goalMd: '优先闭环中台同步',
    });
    assert.equal(patchProjRes.status, 200);
    const patchedProj = await patchProjRes.json();
    assert.equal(patchedProj.health, 'at_risk');
    assert.equal(patchedProj.goalMd, '优先闭环中台同步');

    // 3) Create & update Cycle sprint
    const createCycleRes = await jsonReq(`${base}/api/cycles`, 'POST', {
      workspaceId: ws.id,
      projectId: proj.id,
      name: 'Sprint 1',
      goal: '上线多视图台账',
      status: 'active',
    });
    assert.equal(createCycleRes.status, 201);
    const cyc = await createCycleRes.json();
    assert.equal(cyc.status, 'active');

    const listCyclesRes = await fetch(`${base}/api/cycles?workspaceId=${ws.id}`);
    assert.equal(listCyclesRes.status, 200);
    assert.equal((await listCyclesRes.json()).length, 1);

    // 4) Create Milestone & Requirement, then PATCH requirement meta (must await & return full Requirement)
    const msRes = await jsonReq(`${base}/api/milestones`, 'POST', {
      projectId: proj.id,
      name: 'v0.2.2',
      targetDate: '2026-12-30',
    });
    assert.equal(msRes.status, 201);
    const ms = await msRes.json();

    const reqRes = await jsonReq(`${base}/api/requirements`, 'POST', {
      workspaceId: ws.id,
      projectId: proj.id,
      milestoneId: ms.id,
      title: '支持列表台账分组切换',
      triageStatus: 'triage',
      autoStartClarify: false,
    });
    assert.equal(reqRes.status, 201);
    const createdReq = await reqRes.json();
    assert.equal(createdReq.triageStatus, 'triage');

    const patchReqRes = await jsonReq(`${base}/api/requirements/${createdReq.id}`, 'PATCH', {
      triageStatus: 'accepted',
      cycleId: cyc.id,
      estimatePoints: 5,
      priority: 'p0',
    });
    assert.equal(patchReqRes.status, 200);
    const patchedReq = await patchReqRes.json();
    assert.equal(patchedReq.id, createdReq.id);
    assert.equal(patchedReq.triageStatus, 'accepted');
    assert.equal(patchedReq.cycleId, cyc.id);
    assert.equal(patchedReq.estimatePoints, 5);
    assert.equal(patchedReq.priority, 'p0');

    // 5) Fetch Milestone Release Notes from Hub endpoint
    const notesRes = await fetch(`${base}/api/milestones/${ms.id}/release-notes`);
    assert.equal(notesRes.status, 200);
    const notesJson = await notesRes.json();
    assert.match(notesJson.content, /v0\.2\.2/);
    assert.match(notesJson.content, /支持列表台账分组切换/);

    // 6) Delete Cycle & Project cleanly
    assert.equal((await jsonReq(`${base}/api/cycles/${cyc.id}`, 'DELETE')).status, 200);
    assert.equal((await jsonReq(`${base}/api/projects/${proj.id}`, 'DELETE')).status, 200);
    assert.equal((await jsonReq(`${base}/api/projects/${proj.id}`, 'DELETE')).status, 404);
  } finally {
    await hub.close();
  }
});

import {
  getHandoffVerificationStatus,
  getVerificationStatus,
  HANDOFF_VERIFICATION_LABELS,
} from '@relay-space/core/shared';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderWebWorkbenchHtml(companyName: string): string {
  const safeCompany = escapeHtml(companyName || 'Kite 企业协同空间');
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeCompany} · Kite Web 协同工作台</title>
  <style>
    :root {
      --bg: #f8f7f4;
      --panel: #ffffff;
      --ink: #18181b;
      --muted: #71717a;
      --border: #e4e4e7;
      --emerald: #059669;
      --emerald-bg: #ecfdf5;
      --amber: #d97706;
      --amber-bg: #fffbeb;
      --rose: #e11d48;
      --rose-bg: #fff1f2;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
      background: var(--bg);
      color: var(--ink);
      height: 100vh;
      overflow: hidden;
    }
    button, input, textarea, select { font: inherit; }
    .hidden { display: none !important; }
    .auth-shell {
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .auth-card {
      width: 100%;
      max-width: 420px;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 28px;
      box-shadow: 0 12px 32px rgba(24, 24, 27, 0.06);
    }
    .brand-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      margin-bottom: 8px;
    }
    .field { margin-top: 12px; }
    .field label { display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px; }
    .field input, .field select, .field textarea {
      width: 100%;
      padding: 9px 12px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: #fafafa;
      font-size: 13px;
    }
    .btn {
      border: 1px solid var(--border);
      background: var(--panel);
      color: var(--ink);
      border-radius: 10px;
      padding: 7px 12px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn:hover { background: #f4f4f5; }
    .btn-primary {
      background: var(--ink);
      color: #fff;
      border-color: var(--ink);
    }
    .btn-primary:hover { background: #27272a; }
    .btn-emerald {
      background: var(--emerald);
      color: #fff;
      border-color: var(--emerald);
    }
    .app-grid {
      display: grid;
      grid-template-columns: 280px minmax(0, 1fr) 360px;
      height: 100vh;
    }
    @media (max-width: 1080px) {
      .app-grid { grid-template-columns: 240px minmax(0, 1fr); }
      .right-col { display: none; }
    }
    .left-col {
      border-right: 1px solid var(--border);
      background: #f3f2ee;
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .col-header {
      padding: 14px 16px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      display: inline-block;
      background: var(--emerald);
    }
    .status-dot.offline { background: var(--amber); }
    .req-list {
      flex: 1;
      overflow-y: auto;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .req-item {
      text-align: left;
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid transparent;
      background: transparent;
      cursor: pointer;
    }
    .req-item:hover { background: rgba(255,255,255,0.65); }
    .req-item.active {
      background: var(--panel);
      border-color: var(--border);
      box-shadow: 0 2px 6px rgba(0,0,0,0.03);
    }
    .pill {
      display: inline-flex;
      align-items: center;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      background: #f4f4f5;
      color: #52525b;
    }
    .pill-emerald { background: var(--emerald-bg); color: var(--emerald); }
    .pill-amber { background: var(--amber-bg); color: var(--amber); }
    .pill-rose { background: var(--rose-bg); color: var(--rose); }
    .center-col {
      display: flex;
      flex-direction: column;
      background: var(--bg);
      min-height: 0;
    }
    .msg-stream {
      flex: 1;
      overflow-y: auto;
      padding: 18px 24px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .msg-card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 12px 16px;
      max-width: 780px;
    }
    .msg-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 6px;
    }
    .msg-body {
      font-size: 13.5px;
      line-height: 1.6;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .composer-box {
      padding: 12px 20px 16px;
      border-top: 1px solid var(--border);
      background: rgba(255,255,255,0.75);
    }
    .mention-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 8px;
    }
    .composer-row {
      display: flex;
      gap: 8px;
    }
    .composer-row textarea {
      flex: 1;
      min-height: 54px;
      max-height: 140px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 14px;
      background: var(--panel);
      resize: vertical;
      font-size: 13px;
    }
    .right-col {
      border-left: 1px solid var(--border);
      background: var(--panel);
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .right-body {
      flex: 1;
      overflow-y: auto;
      padding: 14px 16px;
      font-size: 12.5px;
      line-height: 1.55;
    }
    pre.code-view {
      background: #18181b;
      color: #f4f4f5;
      padding: 12px;
      border-radius: 10px;
      overflow-x: auto;
      font-size: 11.5px;
      line-height: 1.5;
    }
  </style>
</head>
<body>
  <div id="auth-view" class="auth-shell hidden">
    <div class="auth-card">
      <div class="brand-badge">Kite Hub · 零安装网页协同台</div>
      <h2 style="margin:0 0 6px;font-size:20px;">${safeCompany}</h2>
      <p id="auth-sub" style="margin:0 0 14px;font-size:12.5px;color:var(--muted);">使用企业邮箱登录，随时随地审阅规格、拍板门控与联动同事。</p>
      <div style="display:flex;gap:6px;margin-bottom:10px;">
        <button id="tab-login" class="btn btn-primary" type="button">员工登录</button>
        <button id="tab-register" class="btn" type="button">口令注册</button>
      </div>
      <form id="auth-form">
        <div id="field-invite" class="field hidden">
          <label>公司邀请口令</label>
          <input id="inp-invite" autocomplete="off" placeholder="管理员分发的邀请口令" />
        </div>
        <div id="field-name" class="field hidden">
          <label>真实姓名 / 花名</label>
          <input id="inp-name" placeholder="例如：张工" />
        </div>
        <div id="field-role" class="field hidden">
          <label>岗位头衔</label>
          <input id="inp-role" placeholder="产品经理 / 架构师 / 研发 / QA" />
        </div>
        <div class="field">
          <label>企业邮箱</label>
          <input id="inp-email" type="email" required placeholder="name@company.com" />
        </div>
        <div class="field">
          <label>登录密码</label>
          <input id="inp-password" type="password" required placeholder="至少 6 位" />
        </div>
        <div id="auth-err" style="color:var(--rose);font-size:12px;margin-top:10px;"></div>
        <button class="btn btn-primary" style="width:100%;margin-top:14px;padding:10px;" type="submit">进入协同空间</button>
      </form>
    </div>
  </div>

  <div id="workbench-view" class="app-grid hidden">
    <aside class="left-col">
      <div class="col-header">
        <div>
          <div style="font-size:13.5px;font-weight:700;">${safeCompany}</div>
          <div style="font-size:11px;color:var(--muted);display:flex;align-items:center;gap:5px;margin-top:2px;">
            <span id="sse-dot" class="status-dot offline"></span>
            <span id="me-label">同步就绪</span>
          </div>
        </div>
        <button id="btn-new-req" class="btn btn-primary" type="button">+ 新建</button>
      </div>
      <div style="padding:8px 10px 0;display:flex;gap:4px;">
        <button data-filter="all" class="btn filter-btn btn-primary" style="padding:4px 8px;font-size:11px;" type="button">全部</button>
        <button data-filter="waiting" class="btn filter-btn" style="padding:4px 8px;font-size:11px;" type="button">待拍板</button>
        <button data-filter="done" class="btn filter-btn" style="padding:4px 8px;font-size:11px;" type="button">已交付</button>
      </div>
      <div id="req-list" class="req-list"></div>
      <div style="padding:10px 14px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--muted);">
        <span>网页轻量端 · 代码在持棒人本机执行</span>
        <button id="btn-logout" class="btn hidden" style="padding:3px 8px;font-size:11px;" type="button">退出</button>
      </div>
    </aside>

    <main class="center-col">
      <div class="col-header" style="background:rgba(255,255,255,0.8);">
        <div style="min-width:0;">
          <div id="room-title" style="font-size:14.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">请选择左侧需求或新建任务</div>
          <div id="room-badges" style="display:flex;gap:6px;margin-top:4px;font-size:11px;"></div>
        </div>
        <div style="display:flex;gap:6px;">
          <button id="btn-stop" class="btn hidden" type="button">暂停执行</button>
        </div>
      </div>
      <div id="msg-stream" class="msg-stream"></div>
      <div class="composer-box">
        <div id="mention-bar" class="mention-bar"></div>
        <div class="composer-row">
          <textarea id="composer-input" placeholder="输入消息、评审意见，或点击上方 @角色 / @同事 派发接力..."></textarea>
          <button id="btn-send" class="btn btn-primary" style="padding:0 18px;" type="button">发送</button>
        </div>
      </div>
    </main>

    <aside class="right-col">
      <div class="col-header">
        <div style="display:flex;gap:6px;">
          <button id="tab-spec" class="btn btn-primary" style="padding:4px 10px;font-size:11.5px;" type="button">Living Spec & AC</button>
          <button id="tab-branch" class="btn" style="padding:4px 10px;font-size:11.5px;" type="button">分支状态 & Diff</button>
        </div>
        <button id="btn-save-spec" class="btn" style="padding:4px 10px;font-size:11.5px;" type="button">保存规格</button>
      </div>
      <div id="right-spec" class="right-body"></div>
      <div id="right-branch" class="right-body hidden"></div>
    </aside>
  </div>

  <script>
    (() => {
      const TOKEN_KEY = 'kite_hub_session_token';
      let token = localStorage.getItem(TOKEN_KEY) || '';
      let authMode = 'login';
      let authInfo = { inviteRequired: false };
      let currentUser = null;
      let workspaces = [];
      let actors = [];
      let presenceMap = {};
      let requirements = [];
      let reqFilter = 'all';
      let selectedId = null;
      let currentDetail = null;
      let eventSource = null;

      const el = (id) => document.getElementById(id);
      const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

      async function api(path, opts = {}) {
        const headers = Object.assign({}, opts.headers || {});
        if (token) headers['Authorization'] = 'Bearer ' + token;
        if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
        const res = await fetch(path, Object.assign({}, opts, { headers }));
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const err = new Error(data.error || ('HTTP ' + res.status));
          err.status = res.status;
          throw err;
        }
        return data;
      }

      function setAuthTab(mode) {
        authMode = mode;
        el('tab-login').className = mode === 'login' ? 'btn btn-primary' : 'btn';
        el('tab-register').className = mode === 'register' ? 'btn btn-primary' : 'btn';
        el('field-name').classList.toggle('hidden', mode !== 'register');
        el('field-role').classList.toggle('hidden', mode !== 'register');
        el('field-invite').classList.toggle('hidden', !(mode === 'register' && authInfo.inviteRequired));
        el('auth-err').textContent = '';
      }

      el('tab-login').onclick = () => setAuthTab('login');
      el('tab-register').onclick = () => setAuthTab('register');

      el('auth-form').onsubmit = async (e) => {
        e.preventDefault();
        el('auth-err').textContent = '';
        try {
          const email = el('inp-email').value.trim();
          const password = el('inp-password').value;
          const payload = authMode === 'register'
            ? {
                email,
                password,
                name: el('inp-name').value.trim() || email.split('@')[0],
                roleTitle: el('inp-role').value.trim() || '成员',
                inviteCode: el('inp-invite').value.trim(),
                deviceName: 'Kite Web Workbench',
              }
            : { email, password, deviceName: 'Kite Web Workbench' };
          const session = await api('/api/auth/' + authMode, {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          token = session.token;
          localStorage.setItem(TOKEN_KEY, token);
          await enterWorkbench();
        } catch (err) {
          el('auth-err').textContent = err.message || '登录失败';
        }
      };

      el('btn-logout').onclick = async () => {
        try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch {}
        token = '';
        localStorage.removeItem(TOKEN_KEY);
        if (eventSource) { eventSource.close(); eventSource = null; }
        el('workbench-view').classList.add('hidden');
        el('auth-view').classList.remove('hidden');
      };

      async function bootstrap() {
        try { authInfo = await api('/api/auth/info'); } catch {}
        setAuthTab('login');
        try {
          await enterWorkbench();
        } catch {
          el('auth-view').classList.remove('hidden');
        }
      }

      async function enterWorkbench() {
        const me = await api('/api/auth/me');
        currentUser = me.user;
        el('auth-view').classList.add('hidden');
        el('workbench-view').classList.remove('hidden');
        el('me-label').textContent = currentUser ? (currentUser.name + ' · ' + currentUser.roleTitle) : '本机免密协同';
        el('btn-logout').classList.toggle('hidden', !currentUser && !token);
        await refreshGlobal();
        connectSse();
      }

      function connectSse() {
        if (eventSource) eventSource.close();
        const qs = token ? ('?token=' + encodeURIComponent(token)) : '';
        eventSource = new EventSource('/api/events' + qs);
        eventSource.onopen = () => el('sse-dot').classList.remove('offline');
        eventSource.onerror = () => el('sse-dot').classList.add('offline');
        eventSource.onmessage = async (ev) => {
          try {
            const data = JSON.parse(ev.data);
            if (data.type === 'presence_changed') {
              presenceMap[data.actorId] = data.presence;
              renderMentionBar();
            } else if (data.type === 'requirement_updated') {
              await loadRequirements();
              if (selectedId === data.requirement.id) await loadDetail(selectedId);
            } else if (
              data.requirementId &&
              data.requirementId === selectedId &&
              (data.type === 'message_created' || data.type === 'spec_updated' || data.type === 'branch_report_updated' || data.type === 'run_finished')
            ) {
              await loadDetail(selectedId);
            }
          } catch {}
        };
      }

      async function refreshGlobal() {
        const [wsList, actorList, presList] = await Promise.all([
          api('/api/workspaces'),
          api('/api/actors'),
          api('/api/presence').catch(() => []),
        ]);
        workspaces = wsList;
        actors = actorList;
        presenceMap = {};
        for (const p of presList) presenceMap[p.actorId] = p.presence;
        renderMentionBar();
        await loadRequirements();
      }

      async function loadRequirements() {
        const wsId = workspaces[0]?.id;
        requirements = await api('/api/requirements' + (wsId ? ('?workspaceId=' + encodeURIComponent(wsId)) : ''));
        if (!selectedId && requirements.length > 0) {
          selectedId = requirements[0].id;
          await loadDetail(selectedId);
        }
        renderReqList();
      }

      function renderReqList() {
        const box = el('req-list');
        const filtered = requirements.filter((r) => {
          if (reqFilter === 'waiting') return r.status === 'waiting_human' || r.status === 'blocked';
          if (reqFilter === 'done') return r.stage === 'done';
          return r.stage !== 'archived';
        });
        if (filtered.length === 0) {
          box.innerHTML = '<div style="padding:20px 10px;text-align:center;color:var(--muted);font-size:12px;">暂无匹配需求</div>';
          return;
        }
        box.innerHTML = filtered.map((r) => {
          const statusBadge = r.status === 'running'
            ? '<span class="pill pill-emerald">运行中</span>'
            : r.status === 'waiting_human'
              ? '<span class="pill pill-amber">待拍板</span>'
              : r.status === 'blocked'
                ? '<span class="pill pill-rose">需处理</span>'
                : '<span class="pill">' + esc(r.stage) + '</span>';
          return '<button type="button" class="req-item ' + (r.id === selectedId ? 'active' : '') + '" data-id="' + esc(r.id) + '">' +
            '<div style="font-size:13px;font-weight:600;margin-bottom:5px;word-break:break-word;">' + esc(r.title) + '</div>' +
            '<div style="display:flex;gap:6px;align-items:center;">' +
              '<span class="pill">' + esc((r.priority || 'p1').toUpperCase()) + '</span>' +
              statusBadge +
            '</div>' +
          '</button>';
        }).join('');
        box.querySelectorAll('.req-item').forEach((btn) => {
          btn.onclick = async () => {
            selectedId = btn.getAttribute('data-id');
            renderReqList();
            await loadDetail(selectedId);
          };
        });
      }

      document.querySelectorAll('.filter-btn').forEach((btn) => {
        btn.onclick = () => {
          reqFilter = btn.getAttribute('data-filter') || 'all';
          document.querySelectorAll('.filter-btn').forEach((b) => {
            b.className = b === btn ? 'btn filter-btn btn-primary' : 'btn filter-btn';
          });
          renderReqList();
        };
      });

      function renderMentionBar() {
        const bar = el('mention-bar');
        const visible = actors.filter((a) => a.id !== 'actor_human_local');
        bar.innerHTML = visible.map((a) => {
          const online = a.kind === 'agent' || presenceMap[a.id] === 'online';
          return '<button type="button" class="btn mention-chip" style="padding:3px 9px;font-size:11.5px;" data-name="' + esc(a.name) + '">' +
            '@' + esc(a.name) + (a.kind !== 'agent' ? (online ? ' · 在线' : ' · 离线') : '') +
          '</button>';
        }).join('');
        bar.querySelectorAll('.mention-chip').forEach((chip) => {
          chip.onclick = () => {
            const ta = el('composer-input');
            const prefix = ta.value && !ta.value.endsWith(' ') ? ' ' : '';
            ta.value = ta.value + prefix + '@' + chip.getAttribute('data-name') + ' ';
            ta.focus();
          };
        });
      }

      async function loadDetail(id) {
        if (!id) return;
        currentDetail = await api('/api/requirements/' + encodeURIComponent(id));
        const req = currentDetail.requirement;
        el('room-title').textContent = req.title;
        el('room-badges').innerHTML =
          '<span class="pill">' + esc(req.id) + '</span>' +
          '<span class="pill">' + esc((req.priority || 'p1').toUpperCase()) + '</span>' +
          '<span class="pill pill-emerald">阶段: ' + esc(req.stage) + '</span>' +
          (req.branchName ? '<span class="pill">' + esc(req.branchName) + '</span>' : '');
        el('btn-stop').classList.toggle('hidden', req.status !== 'running');
        renderMessages();
        renderRightPanels();
      }

      function actorNameOf(actorId) {
        const found = actors.find((a) => a.id === actorId);
        return found ? found.name : actorId;
      }

      // Keep the inline workbench on the same rules as the desktop without a second bundle.
      const getVerificationStatus = ${getVerificationStatus.toString()};
      const getHandoffVerificationStatus = ${getHandoffVerificationStatus.toString()};
      const verificationLabels = ${JSON.stringify(HANDOFF_VERIFICATION_LABELS)};
      const verificationColors = { passed: 'pill-emerald', failed: 'pill-rose', invalid_config: 'pill-amber' };

      function renderHandoffVerification(payload) {
        const status = getHandoffVerificationStatus(payload);
        if (!status) return '';
        const att = payload.harnessAttestation;
        const details = [];
        if (status === 'invalid_config') details.push('.kite/verify.json');
        if (typeof att?.diffStat === 'string' && att.diffStat) details.push(att.diffStat.slice(0, 160));
        if (Array.isArray(att?.verificationRuns)) {
          for (const run of att.verificationRuns) {
            if (typeof run?.command === 'string' && run.command.trim() && Number.isInteger(run.exitCode)) {
              details.push('$ ' + run.command + ' · exit ' + run.exitCode);
            }
          }
        }
        return '<div style="margin-top:8px;"><span class="pill ' + (verificationColors[status] || '') + '">' +
          esc(verificationLabels[status]) + '</span>' +
          details.map((line) => '<div style="margin-top:4px;overflow-wrap:anywhere;"><code>' + esc(line) + '</code></div>').join('') +
          '</div>';
      }

      function renderMessages() {
        const box = el('msg-stream');
        const msgs = (currentDetail?.messages || []).filter((m) => m.msgType !== 'tool_trace');
        if (msgs.length === 0) {
          box.innerHTML = '<div style="color:var(--muted);font-size:13px;">尚无对话记录，可在下方输入消息或 @角色 开始协作。</div>';
          return;
        }
        box.innerHTML = msgs.map((m) => {
          const payload = m.payload || {};
          let extra = '';
          if (m.msgType === 'gate_card' && payload.decision === 'pending') {
            extra = '<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);display:flex;gap:8px;">' +
              '<button type="button" class="btn btn-emerald gate-act" data-mid="' + esc(m.id) + '" data-dec="approved">批准放行</button>' +
              '<button type="button" class="btn gate-act" data-mid="' + esc(m.id) + '" data-dec="rejected">打回修改</button>' +
            '</div>';
          } else if (m.msgType === 'clarification_card' && !payload.answered && Array.isArray(payload.questions)) {
            extra = '<div class="clar-form" data-mid="' + esc(m.id) + '" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);">' +
              payload.questions.map((q) =>
                '<div style="margin-bottom:8px;"><div style="font-size:12px;font-weight:600;margin-bottom:4px;">' + esc(q.question) + '</div>' +
                '<input class="clar-inp" data-qid="' + esc(q.id) + '" style="width:100%;padding:6px 10px;border:1px solid var(--border);border-radius:8px;font-size:12px;" placeholder="' + esc((q.options || [])[0] || '输入回答...') + '" value="' + esc((q.options || [])[0] || '') + '" /></div>'
              ).join('') +
              '<button type="button" class="btn btn-primary clar-submit" data-mid="' + esc(m.id) + '">提交澄清回答</button></div>';
          } else if (m.msgType === 'handoff_card') {
            extra = renderHandoffVerification(payload);
          }
          return '<div class="msg-card">' +
            '<div class="msg-meta"><strong>' + esc(actorNameOf(m.actorId)) + '</strong><span>' + new Date(m.createdAt).toLocaleTimeString() + '</span></div>' +
            '<div class="msg-body">' + esc(m.content || payload.gateTitle || payload.summary || payload.title || '') + '</div>' +
            extra +
          '</div>';
        }).join('');
        box.scrollTop = box.scrollHeight;

        box.querySelectorAll('.gate-act').forEach((btn) => {
          btn.onclick = async () => {
            const messageId = btn.getAttribute('data-mid');
            const decision = btn.getAttribute('data-dec');
            await api('/api/requirements/' + encodeURIComponent(selectedId) + '/gate', {
              method: 'POST',
              body: JSON.stringify({ messageId, decision }),
            });
            await loadDetail(selectedId);
          };
        });

        box.querySelectorAll('.clar-submit').forEach((btn) => {
          btn.onclick = async () => {
            const messageId = btn.getAttribute('data-mid');
            const form = box.querySelector('.clar-form[data-mid="' + messageId + '"]');
            const answers = {};
            form.querySelectorAll('.clar-inp').forEach((inp) => {
              answers[inp.getAttribute('data-qid')] = inp.value.trim() || '采用默认方案';
            });
            await api('/api/requirements/' + encodeURIComponent(selectedId) + '/clarification', {
              method: 'POST',
              body: JSON.stringify({ messageId, answers }),
            });
            await loadDetail(selectedId);
          };
        });
      }

      function renderRightPanels() {
        const spec = currentDetail?.spec;
        const acList = spec?.acChecklist || [];
        el('right-spec').innerHTML =
          '<div style="margin-bottom:10px;"><div style="font-weight:700;margin-bottom:6px;">验收标准 (AC ' + acList.length + ')</div>' +
          (acList.length > 0
            ? acList.map((ac) => '<div style="padding:5px 0;border-bottom:1px dashed var(--border);display:flex;justify-content:space-between;gap:6px;"><span>' + esc(ac.id + ': ' + ac.text) + '</span><span class="pill">' + esc(ac.status) + '</span></div>').join('')
            : '<div style="color:var(--muted);">暂无 AC 条目</div>') +
          '</div>' +
          '<div style="font-weight:700;margin-bottom:6px;">规格正文 (Markdown)</div>' +
          '<textarea id="spec-editor" style="width:100%;min-height:280px;padding:10px;border:1px solid var(--border);border-radius:10px;font-family:ui-monospace,monospace;font-size:12px;">' + esc(spec?.contentMd || '') + '</textarea>';

        const br = currentDetail?.branchReport;
        el('right-branch').innerHTML = br
          ? '<div style="display:flex;flex-direction:column;gap:8px;">' +
              '<div><strong>分支:</strong> <code>' + esc(br.branchName) + '</code></div>' +
              '<div><strong>持棒人机器:</strong> ' + esc(br.ownerName + ' @ ' + br.host) + '</div>' +
              '<div><strong>未推送提交:</strong> ' + esc(br.unpushedCount) + ' · <strong>未提交文件:</strong> ' + esc(br.dirtyCount) + '</div>' +
              (br.diffStat ? '<pre class="code-view">' + esc(br.diffStat) + '</pre>' : '') +
              (br.diff ? '<pre class="code-view">' + esc(br.diff.slice(0, 12000)) + '</pre>' : '') +
            '</div>'
          : '<div style="color:var(--muted);">暂无持棒人本机上传的分支状态与代码 Diff（当同事在本机完成 @研发 运行后自动同步至此）。</div>';
      }

      el('tab-spec').onclick = () => {
        el('tab-spec').className = 'btn btn-primary';
        el('tab-branch').className = 'btn';
        el('right-spec').classList.remove('hidden');
        el('right-branch').classList.add('hidden');
      };
      el('tab-branch').onclick = () => {
        el('tab-branch').className = 'btn btn-primary';
        el('tab-spec').className = 'btn';
        el('right-branch').classList.remove('hidden');
        el('right-spec').classList.add('hidden');
      };

      el('btn-save-spec').onclick = async () => {
        if (!selectedId || !el('spec-editor')) return;
        await api('/api/requirements/' + encodeURIComponent(selectedId) + '/spec', {
          method: 'POST',
          body: JSON.stringify({
            contentMd: el('spec-editor').value,
            acChecklist: currentDetail?.spec?.acChecklist || [],
            changeSummary: '网页端修订规格文档',
          }),
        });
        await loadDetail(selectedId);
      };

      el('btn-send').onclick = async () => {
        const content = el('composer-input').value.trim();
        if (!selectedId || !content) return;
        el('composer-input').value = '';
        await api('/api/requirements/' + encodeURIComponent(selectedId) + '/messages', {
          method: 'POST',
          body: JSON.stringify({ content }),
        });
        await loadDetail(selectedId);
      };

      el('btn-stop').onclick = async () => {
        if (!selectedId) return;
        await api('/api/requirements/' + encodeURIComponent(selectedId) + '/interrupt', {
          method: 'POST',
          body: '{}',
        });
        await loadDetail(selectedId);
      };

      el('btn-new-req').onclick = async () => {
        const title = window.prompt('输入新需求标题（默认极速直出模式）：');
        if (!title || !title.trim()) return;
        let wsId = workspaces[0]?.id;
        if (!wsId) {
          const createdWs = await api('/api/workspaces', {
            method: 'POST',
            body: JSON.stringify({ name: '默认协同空间', repoPath: '.' }),
          });
          workspaces = [createdWs];
          wsId = createdWs.id;
        }
        const created = await api('/api/requirements', {
          method: 'POST',
          body: JSON.stringify({
            workspaceId: wsId,
            title: title.trim(),
            workflowTier: 'lite',
            initialPrompt: title.trim(),
            autoStartClarify: false,
          }),
        });
        selectedId = created.id;
        await loadRequirements();
        await loadDetail(selectedId);
      };

      bootstrap();
    })();
  </script>
</body>
</html>`;
}

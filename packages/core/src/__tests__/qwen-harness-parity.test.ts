import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildExternalCliArgs,
  clearWebFetchCacheForTests,
  createRuntimeTools,
  DEFAULT_AGENT_ACTORS,
  fetchSafeWebPage,
  globWorkspaceFiles,
  htmlToCleanMarkdown,
  inspectBrowserPage,
  isPrivateOrReservedIp,
  manageMemoryEntry,
  parseBingRssXml,
  parseDuckDuckGoHtml,
  RelayDatabase,
  RelayOrchestrator,
  resolveLocalBrowserBinary,
  searchMemoryEntries,
  validateSafeHttpUrl,
  WorktreeManager,
  type CompiledRunContext,
  type RuntimeToolCallbacks,
} from '../index.js';

const tmpDirs: string[] = [];
function makeTmpDir(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(d);
  return d;
}

afterEach(() => {
  clearWebFetchCacheForTests();
  for (const d of tmpDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

const noopCallbacks = {
  attachEvidence: async (ev: {
    acId: string;
    kind: 'test_log' | 'api_snapshot' | 'screenshot' | 'command_output';
    title: string;
    content: string;
  }) => ({
    id: 'ev_1',
    requirementId: 'r1',
    acId: ev.acId,
    kind: ev.kind,
    title: ev.title,
    content: ev.content,
    createdBy: 'dev',
    createdAt: 1,
  }),
  spawnSubagent: async ({ roleName }: { roleName: string }) => ({ roleName, summary: 'ok' }),
} as unknown as RuntimeToolCallbacks;

function buildTestCtx(rootDir: string, dynamicTurnContext?: string): CompiledRunContext {
  return {
    requirement: {
      id: 'REQ-HARNESS-33',
      workspaceId: 'ws_1',
      projectId: null,
      milestoneId: null,
      kind: 'feature',
      parentRequirementId: null,
      defectCode: null,
      defectSource: null,
      title: 'Qwen Harness Parity Test',
      priority: 'p1',
      workflowTier: 'lite',
      dueDate: null,
      stage: 'build',
      batonActorId: 'actor_dev',
      status: 'running',
      worktreePath: rootDir,
      branchName: 'req/test',
      prUrl: null,
      feishuChatId: null,
      createdAt: 1,
      updatedAt: 1,
    },
    workspace: {
      id: 'ws_1',
      name: 'demo',
      repoPath: rootDir,
      defaultBranch: 'main',
      remoteUrl: null,
      createdAt: 1,
    },
    actor: DEFAULT_AGENT_ACTORS.find((a) => a.id === 'actor_dev')!,
    latestSpec: null,
    lastHandoff: null,
    recentMessages: [],
    worktreeStatusSummary: 'clean',
    settings: {
      provider: 'demo',
      apiKey: '',
      baseUrl: '',
      defaultModel: 'claude-sonnet-4-20250514',
      feishuAppId: '',
      feishuAppSecret: '',
      feishuEnabled: false,
      syncServerUrl: '',
      userDisplayName: '我',
      permissionMode: 'full_access',
    },
    dynamicTurnContext,
  };
}

describe('v0.3.3 Qwen-Code Harness Parity & Browser Harness Suite', () => {
  it('H-01: blocks SSRF private/cloud-metadata IPs and converts HTML to clean Markdown', async () => {
    expect(isPrivateOrReservedIp('169.254.169.254').isPrivate).toBe(true);
    expect(isPrivateOrReservedIp('10.20.30.40').isPrivate).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.10').isPrivate).toBe(true);
    expect(isPrivateOrReservedIp('172.20.0.1').isPrivate).toBe(true);
    expect(isPrivateOrReservedIp('127.0.0.1').isLoopback).toBe(true);
    expect(isPrivateOrReservedIp('8.8.8.8').isPrivate).toBe(false);

    const blockedMeta = await validateSafeHttpUrl('http://169.254.169.254/latest/meta-data/');
    expect(blockedMeta.ok).toBe(false);
    const blockedLocal = await validateSafeHttpUrl('http://127.0.0.1:8080/admin', {
      allowLocalhost: false,
    });
    expect(blockedLocal.ok).toBe(false);
    const blockedFile = await validateSafeHttpUrl('file:///etc/passwd');
    expect(blockedFile.ok).toBe(false);

    const sampleHtml = `<!doctype html>
      <html>
        <head>
          <title>Kite Browser Docs</title>
          <style>.hidden { display: none; }</style>
          <script>window.__SECRET__ = 123;</script>
        </head>
        <body>
          <main>
            <h1>Quick Start</h1>
            <p>Read the <a href="/guide/install">Install Guide</a> and run <code>pnpm build</code>.</p>
            <pre><code>export const ready = true;</code></pre>
          </main>
        </body>
      </html>`;

    const converted = htmlToCleanMarkdown(sampleHtml, 'https://docs.example.com/intro');
    expect(converted.title).toBe('Kite Browser Docs');
    expect(converted.markdown).toContain('# Quick Start');
    expect(converted.markdown).toContain('[Install Guide](https://docs.example.com/guide/install)');
    expect(converted.markdown).toContain('`pnpm build`');
    expect(converted.markdown).toContain('export const ready = true;');
    expect(converted.markdown).not.toContain('__SECRET__');

    // Live HTTP fetch + cache test against ephemeral loopback server (with allowLocalhost: true)
    const srv = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(sampleHtml);
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const port = (srv.address() as { port: number }).port;
    try {
      const first = await fetchSafeWebPage(`http://127.0.0.1:${port}/`, { allowLocalhost: true });
      expect(first.ok).toBe(true);
      expect(first.title).toBe('Kite Browser Docs');
      expect(first.content).toContain('# Quick Start');
      expect(first.fromCache).toBeUndefined();

      const second = await fetchSafeWebPage(`http://127.0.0.1:${port}/`, { allowLocalhost: true });
      expect(second.ok).toBe(true);
      expect(second.fromCache).toBe(true);
    } finally {
      srv.close();
    }
  });

  it('H-02: parses Bing RSS and DuckDuckGo HTML search results cleanly without vendor lock-in', () => {
    const rss = `<?xml version="1.0" encoding="utf-8" ?>
      <rss version="2.0"><channel>
        <item>
          <title>Playwright ARIA Snapshot Guide</title>
          <link>https://playwright.dev/docs/aria-snapshots</link>
          <description><![CDATA[Learn how <b>ariaSnapshot</b> captures semantic UI trees.]]></description>
        </item>
      </channel></rss>`;
    const bingItems = parseBingRssXml(rss);
    expect(bingItems).toEqual([
      {
        title: 'Playwright ARIA Snapshot Guide',
        url: 'https://playwright.dev/docs/aria-snapshots',
        snippet: 'Learn how ariaSnapshot captures semantic UI trees.',
      },
    ]);

    const ddgHtml = `
      <div>
        <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fgithub.com%2FQwenLM%2Fqwen-code">QwenLM/qwen-code</a>
        <a class="result__snippet">Open-source AI coding agent for terminal &amp; browser.</a>
      </div>`;
    const ddgItems = parseDuckDuckGoHtml(ddgHtml);
    expect(ddgItems).toEqual([
      {
        title: 'QwenLM/qwen-code',
        url: 'https://github.com/QwenLM/qwen-code',
        snippet: 'Open-source AI coding agent for terminal & browser.',
      },
    ]);
  });

  it('H-03: drives real headless Chrome over CDP to click SPA elements, catch console.error, capture PNG screenshot, and store VerificationEvidence', async () => {
    const browserBin = resolveLocalBrowserBinary();
    if (!browserBin) {
      // Skip only in minimal containers with no Chromium installed
      return;
    }

    const dir = makeTmpDir('kite-cdp-live-');
    const spaHtml = `<!doctype html>
      <html>
        <head><meta charset="utf-8"><title>Kite Live SPA Preview</title></head>
        <body style="font-family: sans-serif; padding: 32px;">
          <h1>订单控制台</h1>
          <p id="status-text">初始待命</p>
          <button id="load-btn" onclick="document.getElementById('status-text').innerText = '已成功加载 42 条订单'; console.error('DEPRECATED_ORDER_API_V1');">
            加载订单数据
          </button>
        </body>
      </html>`;

    const srv = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(spaHtml);
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const port = (srv.address() as { port: number }).port;
    const previewUrl = `http://127.0.0.1:${port}/`;

    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      const inspected = await inspectBrowserPage({
        url: previewUrl,
        allowLocalhost: true,
        actions: [{ type: 'click', target: '加载订单数据' }],
        captureScreenshot: true,
        screenshotDir: path.join(dir, 'shots'),
      });

      expect(inspected.ok, inspected.error).toBe(true);
      expect(inspected.title).toBe('Kite Live SPA Preview');
      expect(inspected.visibleText).toContain('已成功加载 42 条订单');
      expect(inspected.consoleErrors.some((e) => e.includes('DEPRECATED_ORDER_API_V1'))).toBe(true);
      expect(inspected.screenshotPath).toBeDefined();
      expect(path.dirname(inspected.screenshotPath!)).toBe(path.join(dir, 'shots'));
      const pngBytes = fs.readFileSync(inspected.screenshotPath!);
      // PNG magic signature: 89 50 4E 47
      expect(pngBytes[0]).toBe(0x89);
      expect(pngBytes[1]).toBe(0x50);
      expect(inspected.screenshotDataUrl?.startsWith('data:image/')).toBe(true);

      // Verify host verification gate automatically records visual screenshot evidence
      const ws = db.createWorkspace({
        name: 'spa-repo',
        repoPath: dir,
        defaultBranch: 'main',
      });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '验证订单页渲染',
        initialPrompt: '',
        autoStartClarify: false,
      });
      const verifyRes = await orch.runRequirementVerification(req.id, {
        previewUrls: [previewUrl],
      });
      expect(verifyRes.ok).toBe(true);
      const evidences = db.listEvidences(req.id);
      const shotEv = evidences.find((e) => e.kind === 'screenshot');
      expect(shotEv).toBeDefined();
      expect(shotEv!.content).toContain('data:image/');
      const tools = createRuntimeTools(buildTestCtx(dir), noopCallbacks, new WorktreeManager());
      const toolShot = await tools.browser_inspect.execute!(
        { url: previewUrl, attachToAcId: 'AC-1' }, { toolCallId: 'preview', messages: [] }
      ) as { ok: boolean; attachedEvidenceId?: string; screenshotPath?: string };
      expect(toolShot).toMatchObject({ ok: true, attachedEvidenceId: 'ev_1' });
      expect(toolShot).not.toHaveProperty('screenshotDataUrl');
      const pictures = [JSON.parse(shotEv!.content).screenshotPath, toolShot.screenshotPath] as string[];
      expect(fs.existsSync(path.join(dir, '.kite', 'screenshots'))).toBe(false);
      const folders = pictures.map(p => path.dirname(p));
      expect(new Set(folders).size).toBe(2);
      for (const file of pictures) {
        const folder = path.dirname(file);
        expect(path.basename(folder)).toMatch(/^kite-screenshots-[A-Za-z0-9]+$/);
        expect(fs.realpathSync.native(path.dirname(folder))).toBe(fs.realpathSync.native(os.tmpdir()));
        tmpDirs.push(folder);
        expect(fs.readFileSync(file).subarray(0, 4).toString('hex')).toBe('89504e47');
        if (process.platform !== 'win32') {
          expect(fs.statSync(folder).mode & 0o077).toBe(0);
          expect(fs.statSync(file).mode & 0o077).toBe(0);
        }
      }
    } finally {
      db.close();
      srv.close();
    }
  }, 45_000);

  it('H-04: enforces Prior-Read before mutating existing files and detects external stale modifications', async () => {
    const dir = makeTmpDir('kite-prior-read-');
    const existingPath = path.join(dir, 'service.ts');
    const originalContent = 'export const port = 3000;\nexport const host = "0.0.0.0";\n';
    fs.writeFileSync(existingPath, originalContent, 'utf-8');

    const tools = createRuntimeTools(
      buildTestCtx(dir),
      noopCallbacks,
      new WorktreeManager(),
      { enforcePriorReadOnEdit: true }
    );

    // 1. Blind write_file overwrite on existing unread file MUST be blocked
    const blindWrite = (await tools.write_file.execute!(
      { filePath: 'service.ts', content: 'export const port = 9999;\n' },
      { toolCallId: 'w1', messages: [] }
    )) as { ok: boolean; blockedByPriorRead?: boolean };
    expect(blindWrite.ok).toBe(false);
    expect(blindWrite.blockedByPriorRead).toBe(true);
    expect(fs.readFileSync(existingPath, 'utf-8')).toBe(originalContent);

    // 2. Blind edit_file before read_file MUST be blocked when enforcePriorReadOnEdit=true
    const blindEdit = (await tools.edit_file.execute!(
      {
        filePath: 'service.ts',
        target: 'port = 3000',
        replacement: 'port = 4000',
      },
      { toolCallId: 'e1', messages: [] }
    )) as { ok: boolean; blockedByPriorRead?: boolean };
    expect(blindEdit.ok).toBe(false);
    expect(blindEdit.blockedByPriorRead).toBe(true);

    // 3. After read_file, edit_file succeeds cleanly
    await tools.read_file.execute!(
      { filePath: 'service.ts' },
      { toolCallId: 'r1', messages: [] }
    );
    const validEdit = (await tools.edit_file.execute!(
      {
        filePath: 'service.ts',
        target: 'port = 3000',
        replacement: 'port = 4000',
      },
      { toolCallId: 'e2', messages: [] }
    )) as { ok: boolean };
    expect(validEdit.ok).toBe(true);

    // 4. External modification invalidates snapshot -> staleFileSnapshot guard blocks stale overwrite
    const externallyChanged =
      'export const port = 4000;\nexport const host = "127.0.0.1";\nexport const extra = true;\n';
    fs.writeFileSync(existingPath, externallyChanged, 'utf-8');
    const staleEdit = (await tools.edit_file.execute!(
      {
        filePath: 'service.ts',
        target: 'port = 4000',
        replacement: 'port = 5000',
      },
      { toolCallId: 'e3', messages: [] }
    )) as { ok: boolean; staleFileSnapshot?: boolean };
    expect(staleEdit.ok).toBe(false);
    expect(staleEdit.staleFileSnapshot).toBe(true);

    // 5. Pinned @file#L slice in dynamicTurnContext pre-seeds readTracker
    const pinnedTools = createRuntimeTools(
      buildTestCtx(dir, '## 精准文件引用片段 (@file#L)\n\n### @service.ts#L1-3\n```\n1: ...\n```'),
      noopCallbacks,
      new WorktreeManager(),
      { enforcePriorReadOnEdit: true }
    );
    const pinnedEdit = (await pinnedTools.edit_file.execute!(
      {
        filePath: 'service.ts',
        target: 'port = 4000',
        replacement: 'port = 8080',
      },
      { toolCallId: 'e4', messages: [] }
    )) as { ok: boolean };
    expect(pinnedEdit.ok).toBe(true);
  });

  it('H-05: supports glob_files, structured memory CRUD/search, qwen_code CLI args, and built-in role capability upgrades', async () => {
    const dir = makeTmpDir('kite-glob-mem-');
    const fakeHome = makeTmpDir('kite-home-');
    fs.mkdirSync(path.join(dir, 'src', 'auth'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'auth', 'login.tsx'), 'export {}');
    fs.writeFileSync(path.join(dir, 'src', 'auth', 'login.test.ts'), 'export {}');
    fs.writeFileSync(path.join(dir, 'package.json'), '{}');
    fs.writeFileSync(path.join(dir, 'node_modules', 'pkg', 'index.ts'), 'export {}');

    const globRes = globWorkspaceFiles(dir, '**/*.{tsx,json}');
    expect(globRes.matches).toEqual(['package.json', 'src/auth/login.tsx']);

    // Memory remember -> in-place update -> cross-scope search -> forget
    const created = manageMemoryEntry(dir, {
      action: 'remember',
      scope: 'workspace',
      title: '打包镜像源约定',
      detail: '本机打包必须配置 ELECTRON_MIRROR 使用国内镜像。',
      author: '研发',
      homeDir: fakeHome,
    });
    expect(created.ok).toBe(true);
    expect(created.updatedExisting).toBe(false);

    const updated = manageMemoryEntry(dir, {
      action: 'remember',
      scope: 'workspace',
      title: '打包镜像源约定',
      detail: '本机打包必须同时配置 ELECTRON_MIRROR 与 CSC_IDENTITY_AUTO_DISCOVERY=false。',
      author: '研发',
      homeDir: fakeHome,
    });
    expect(updated.ok).toBe(true);
    expect(updated.updatedExisting).toBe(true);

    manageMemoryEntry(dir, {
      action: 'remember',
      scope: 'global',
      title: '全局中文回复偏好',
      detail: '所有技术方案与评审结论默认使用简洁中文输出。',
      author: '我',
      homeDir: fakeHome,
    });

    const allHits = searchMemoryEntries(dir, {
      query: 'ELECTRON_MIRROR',
      scope: 'all',
      includeGlobal: true,
      homeDir: fakeHome,
    });
    expect(allHits).toHaveLength(1);
    expect(allHits[0].detail).toContain('CSC_IDENTITY_AUTO_DISCOVERY=false');

    const forgotten = manageMemoryEntry(dir, {
      action: 'forget',
      scope: 'workspace',
      query: '打包镜像源约定',
      homeDir: fakeHome,
    });
    expect(forgotten.removedCount).toBe(1);
    expect(
      searchMemoryEntries(dir, {
        query: 'ELECTRON_MIRROR',
        scope: 'workspace',
        homeDir: fakeHome,
      })
    ).toHaveLength(0);

    // Qwen Code CLI headless argument mapping
    expect(
      buildExternalCliArgs('qwen_code', 'fix bug', { canWrite: true, isGitRepo: true })
    ).toEqual(['-p', 'fix bug', '--approval-mode', 'auto-edit']);
    expect(
      buildExternalCliArgs('qwen_code', 'explain arch', { canWrite: false, isGitRepo: true })
    ).toEqual(['-p', 'explain arch', '--approval-mode', 'plan']);

    // Existing DB built-in actor upgrade check
    const db = await RelayDatabase.open(null);
    try {
      const dev = db.getActor('actor_dev')!;
      expect(dev.allowedTools).toEqual(
        expect.arrayContaining([
          'glob_files',
          'web_fetch',
          'web_search',
          'browser_inspect',
          'manage_memory',
          'search_memory',
        ])
      );
    } finally {
      db.close();
    }
  });
});

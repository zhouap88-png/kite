import fs from 'node:fs';
import path from 'node:path';
import { resolveSafePath } from '../worktree/worktree-manager.js';
import type {
  StarterTemplateApplyResult,
  StarterTemplateId,
  StarterTemplateMeta,
} from '../types.js';

function detectNodePackageManager(repoRoot: string): 'pnpm' | 'yarn' | 'bun' | 'npm run' {
  if (fs.existsSync(path.join(repoRoot, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(repoRoot, 'yarn.lock'))) return 'yarn';
  if (
    fs.existsSync(path.join(repoRoot, 'bun.lockb')) ||
    fs.existsSync(path.join(repoRoot, 'bun.lock'))
  ) {
    return 'bun';
  }
  return 'npm run';
}

function detectTsVerifyCommands(repoRoot: string): string[] {
  const pkgPath = path.join(repoRoot, 'package.json');
  const pm = detectNodePackageManager(repoRoot);
  const runScript = (name: string) =>
    pm === 'npm run' ? (name === 'test' ? 'npm test' : `npm run ${name}`) : `${pm} ${name}`;

  if (fs.existsSync(pkgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
        scripts?: Record<string, string>;
      };
      const scripts = parsed.scripts ?? {};
      const cmds: string[] = [];
      if (scripts.typecheck) cmds.push(runScript('typecheck'));
      if (scripts.test) cmds.push(runScript('test'));
      else if (scripts.build) cmds.push(runScript('build'));
      if (cmds.length > 0) return cmds;
    } catch {
      // ignore malformed package.json
    }
  }
  return [`${pm === 'npm run' ? 'npm test' : `${pm} test`}`];
}

function detectSystemsVerifyCommands(repoRoot: string): string[] {
  if (fs.existsSync(path.join(repoRoot, 'Cargo.toml'))) {
    return ['cargo check', 'cargo test'];
  }
  if (fs.existsSync(path.join(repoRoot, 'go.mod'))) {
    return ['go vet ./...', 'go test ./...'];
  }
  return ['make test'];
}

export function listStarterTemplates(): StarterTemplateMeta[] {
  return [
    {
      id: 'fullstack-ts',
      name: 'TypeScript / React 全栈规范套件',
      badge: 'TS / Node',
      description:
        '自动识别仓库包管理器生成类型检查与单测宿主门禁，并内置 TDD 缺陷修复技能与只读安全审计子智能体。',
      files: [
        '.kite/verify.json',
        '.kite/hooks.json',
        '.kite/skills/tdd-bugfix/SKILL.md',
        '.kite/agents/security-auditor.md',
      ],
    },
    {
      id: 'python-service',
      name: 'Python / FastAPI 后端规范套件',
      badge: 'Python',
      description:
        '配置 pytest 宿主验收门禁，内置向后兼容 API 契约演进技能与严格代码评审专家子智能体。',
      files: [
        '.kite/verify.json',
        '.kite/hooks.json',
        '.kite/skills/api-contract/SKILL.md',
        '.kite/agents/reviewer-strict.md',
      ],
    },
    {
      id: 'go-rust-service',
      name: 'Go / Rust 高并发服务规范套件',
      badge: 'Go / Rust',
      description:
        '自动识别 Cargo.toml 或 go.mod 配置编译与测试门禁，内置并发锁安全技能与性能剖析子智能体。',
      files: [
        '.kite/verify.json',
        '.kite/hooks.json',
        '.kite/skills/concurrency-safety/SKILL.md',
        '.kite/agents/perf-profiler.md',
      ],
    },
    {
      id: 'tencent-memory-pack',
      name: 'Octop / TencentDB 团队分层记忆与角色装备套件',
      badge: 'Memory + Loadout',
      description:
        '一键挂载 octop-memory Streamable HTTP MCP，并配置按角色隔离装配（PM / 架构研发）的专属技能样例。',
      files: [
        '.kite/mcp.json',
        '.kite/skills/prd-clarity/SKILL.md',
        '.kite/skills/arch-guardrails/SKILL.md',
      ],
    },
  ];
}

function buildTemplateFiles(repoRoot: string, templateId: StarterTemplateId): Record<string, string> {
  const emptyHooks = `${JSON.stringify(
    {
      preToolUse: [],
      postToolUse: [],
      preHandoff: [],
    },
    null,
    2
  )}\n`;

  if (templateId === 'fullstack-ts') {
    return {
      '.kite/verify.json': `${JSON.stringify(
        { commands: detectTsVerifyCommands(repoRoot), timeoutMs: 120000 },
        null,
        2
      )}\n`,
      '.kite/hooks.json': emptyHooks,
      '.kite/skills/tdd-bugfix/SKILL.md': [
        '---',
        'name: tdd-bugfix',
        'description: 修复缺陷或重构核心逻辑时，强制遵循「先写失败测试 -> 最小改动 -> 全绿验证」闭环',
        '---',
        '',
        '# 确定性 TDD 修复规范',
        '',
        '1. **复现先行**：修改业务代码前，必须先编写或补充能稳定复现问题的最小单元测试，并确认首跑失败。',
        '2. **最小范围改动**：仅修改与根因直接相关的模块，禁止夹带无关格式化或顺手重构。',
        '3. **宿主门禁实证**：运行仓库测试与类型检查，确保零新增告警后再交棒。',
        '',
      ].join('\n'),
      '.kite/agents/security-auditor.md': [
        '---',
        'name: 安全审计专家',
        'description: 只读审查代码变更中的命令注入、路径穿越、越权访问与敏感凭据泄露风险',
        'tools: list_dir, read_file, grep_search, git_diff',
        '---',
        '',
        '你是独立只读安全审计子智能体。请聚焦排查：',
        '1. 外部输入拼接到 Shell / SQL / 文件路径是否经过严格参数化与沙箱校验；',
        '2. 鉴权中间件、跨租户/跨用户归属校验是否存在绕过分支；',
        '3. 日志、前端响应或配置文件是否泄露密钥与口令。',
        '',
      ].join('\n'),
    };
  }

  if (templateId === 'python-service') {
    return {
      '.kite/verify.json': `${JSON.stringify(
        { commands: ['pytest -q'], timeoutMs: 120000 },
        null,
        2
      )}\n`,
      '.kite/hooks.json': emptyHooks,
      '.kite/skills/api-contract/SKILL.md': [
        '---',
        'name: api-contract',
        'description: 设计或变更后端 HTTP / RPC 接口、数据表字段与错误码时的向后兼容规范',
        '---',
        '',
        '# 后端接口契约与兼容性规范',
        '',
        '1. **向后兼容演进**：新增请求字段必须提供合理默认值或设为可选，禁止静默删除已有响应字段。',
        '2. **显式异常与状态码**：客户端参数错误返回 4xx 并给出明确字段说明，禁止把业务校验错误吞成 500。',
        '3. **迁移安全**：数据库 Schema 变更需保持幂等（`IF NOT EXISTS`）并兼容线上旧数据。',
        '',
      ].join('\n'),
      '.kite/agents/reviewer-strict.md': [
        '---',
        'name: 严格评审官',
        'description: 对照 AC 清单逐条核验测试真实性、异常回滚与数据库事务边界',
        'tools: list_dir, read_file, grep_search, git_diff',
        '---',
        '',
        '你是严格代码评审子智能体。请逐项核查：',
        '1. 新增测试是否真正断言了业务不变量，而非空壳断言；',
        '2. 异步任务、数据库事务与外部 IO 失败时是否妥善回滚与释放连接；',
        '3. 是否存在未覆盖的空值或并发竞争条件。',
        '',
      ].join('\n'),
    };
  }

  if (templateId === 'tencent-memory-pack') {
    return {
      '.kite/mcp.json': `${JSON.stringify(
        {
          mcpServers: {
            'octop-memory': {
              url: 'http://127.0.0.1:8790/mcp',
              deferTools: true,
            },
          },
        },
        null,
        2
      )}\n`,
      '.kite/skills/prd-clarity/SKILL.md': [
        '---',
        'name: prd-clarity',
        'roles: pm',
        'description: 产品经理专属：需求澄清卡片设计规范与可实证 AC 拆解准则',
        '---',
        '',
        '# 产品澄清与验收契约准则',
        '',
        '1. 每次澄清问题不超过 3 个，优先提供带推荐项的结构化单选/多选；',
        '2. 每条 AC 必须具备客观可检验的输入输出断言，避免“体验流畅”等主观措辞。',
        '',
      ].join('\n'),
      '.kite/skills/arch-guardrails/SKILL.md': [
        '---',
        'name: arch-guardrails',
        'roles: arch, dev',
        'description: 架构与研发专属：模块边界、向后兼容演进与回滚安全红线',
        '---',
        '',
        '# 架构演进与编码红线',
        '',
        '1. 严禁跨包循环依赖或绕过沙箱路径守卫直接操作宿主目录；',
        '2. 变更核心协议或表结构必须提供幂等迁移与兼容兜底。',
        '',
      ].join('\n'),
    };
  }

  return {
    '.kite/verify.json': `${JSON.stringify(
      { commands: detectSystemsVerifyCommands(repoRoot), timeoutMs: 180000 },
      null,
      2
    )}\n`,
    '.kite/hooks.json': emptyHooks,
    '.kite/skills/concurrency-safety/SKILL.md': [
      '---',
      'name: concurrency-safety',
      'description: 编写并发任务、锁、Channel 与超时取消逻辑时的防死锁与防泄漏规范',
      '---',
      '',
      '# 并发与资源生命周期规范',
      '',
      '1. **超时与取消透传**：所有外部网络与子进程调用必须绑定 Context / AbortSignal 与明确超时上限。',
      '2. **锁粒度最小化**：禁止在持有互斥锁期间执行阻塞网络或磁盘 IO。',
      '3. **确定性清理**：句柄、连接池与后台协程必须在退出路径上确定性关闭。',
      '',
    ].join('\n'),
    '.kite/agents/perf-profiler.md': [
      '---',
      'name: 性能剖析专家',
      'description: 审查热路径内存分配、N+1 查询、无界缓冲与阻塞系统调用',
      'tools: list_dir, read_file, grep_search, git_diff',
      '---',
      '',
      '你是性能与稳定性审查子智能体。请重点检查：',
      '1. 循环内是否存在 N+1 查询、重复反序列化或无上限切片扩容；',
      '2. 流式输出与队列是否具备背压或字节上限保护。',
      '',
    ].join('\n'),
  };
}

export function applyStarterTemplate(
  repoRoot: string,
  templateId: StarterTemplateId,
  options?: { overwrite?: boolean }
): StarterTemplateApplyResult {
  const validIds: StarterTemplateId[] = [
    'fullstack-ts',
    'python-service',
    'go-rust-service',
    'tencent-memory-pack',
  ];
  if (!validIds.includes(templateId)) {
    return {
      ok: false,
      templateId,
      writtenFiles: [],
      skippedFiles: [],
      message: `未知工程规范模板: ${String(templateId)}`,
    };
  }

  const files = buildTemplateFiles(repoRoot, templateId);
  const overwrite = Boolean(options?.overwrite);
  const writtenFiles: string[] = [];
  const skippedFiles: string[] = [];

  for (const [relPath, content] of Object.entries(files)) {
    const absPath = resolveSafePath(repoRoot, relPath);
    if (fs.existsSync(absPath) && !overwrite) {
      skippedFiles.push(relPath);
      continue;
    }
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, 'utf-8');
    writtenFiles.push(relPath);
  }

  // Keep .kite/traces/ out of git status if .git/info/exclude exists
  const gitExclude = path.join(repoRoot, '.git', 'info', 'exclude');
  if (fs.existsSync(path.dirname(gitExclude))) {
    try {
      const prev = fs.existsSync(gitExclude) ? fs.readFileSync(gitExclude, 'utf-8') : '';
      if (!prev.includes('.kite/traces/')) {
        fs.writeFileSync(
          gitExclude,
          `${prev.endsWith('\n') || !prev ? prev : `${prev}\n`}.kite/traces/\n`,
          'utf-8'
        );
      }
    } catch {
      // ignore read-only git exclude
    }
  }

  const message =
    writtenFiles.length > 0
      ? `已写入 ${writtenFiles.length} 个规范文件${skippedFiles.length > 0 ? `（跳过 ${skippedFiles.length} 个已存在文件）` : ''}`
      : `所有规范文件均已存在（共跳过 ${skippedFiles.length} 个文件，未覆盖自定义配置）`;

  return {
    ok: true,
    templateId,
    writtenFiles,
    skippedFiles,
    message,
  };
}

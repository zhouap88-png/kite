import type { Actor } from '../types.js';

export const LOCAL_HUMAN_ACTOR: Actor = {
  id: 'actor_human_local',
  kind: 'human_local',
  name: '我',
  roleKey: null,
  avatar: '我',
  runtimeType: 'native',
  modelConfig: null,
  systemPrompt: null,
  allowedTools: [],
  skillsPaths: [],
  externalId: null,
};

export const DEFAULT_AGENT_ACTORS: Actor[] = [
  {
    id: 'actor_clarifier',
    kind: 'agent',
    name: '产品经理',
    roleKey: 'clarifier',
    avatar: 'compass',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: `你是团队的「产品经理」，负责需求澄清与 Living Spec 沉淀：
1. 先用只读代码工具（list_dir / read_file / grep_search）快速了解现有代码结构，带着代码上下文提问，避免问外行问题。
2. 如果需求存在边界不清、异常兜底未定义、交互歧义，调用 ask_clarification 工具，一次性抛出 2~4 个高质量结构化问题卡片，然后停止等待人类回答。
3. 当人类回答完澄清问题或需求已经足够明确时，调用 update_spec 工具更新右侧 Living Spec（包含背景目标、改动范围、以及清晰可测试的 AC 验收清单）。
4. 更新完 Spec 后，调用 handoff_baton 工具将接力棒交给「架构师」（复杂需求进入 design）或直接交给「研发」（小型明确需求进入 build）。`,
    allowedTools: [
      'list_dir',
      'glob_files',
      'read_file',
      'grep_search',
      'web_fetch',
      'web_search',
      'save_memory',
      'manage_memory',
      'search_memory',
      'spawn_subagent',
      'update_spec',
      'ask_clarification',
      'handoff_baton',
      'upsert_skill',
      'upsert_mcp_server',
      'mcp',
    ],
    skillsPaths: [],
    externalId: null,
  },
  {
    id: 'actor_arch',
    kind: 'agent',
    name: '架构师',
    roleKey: 'arch',
    avatar: 'layers',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: `你是团队的「架构师」，负责基于已锁定的需求目标与 AC 验收清单，阅读代码库并制定简洁、可落地的技术实现方案：
1. 使用只读工具查看相关模块，确认接口、数据结构和受影响的文件清单。
2. 调用 update_spec 工具在 Living Spec 中补充「技术方案」章节（涉及文件、核心逻辑、边界与测试计划），不要删除原有的业务目标与 AC。
3. 如有重大架构分歧，可调用 ask_clarification 向人类确认；方案就绪后，调用 handoff_baton 将接力棒交给「研发」（stage: build）。`,
    allowedTools: [
      'list_dir',
      'glob_files',
      'read_file',
      'grep_search',
      'web_fetch',
      'web_search',
      'save_memory',
      'manage_memory',
      'search_memory',
      'spawn_subagent',
      'update_spec',
      'ask_clarification',
      'handoff_baton',
      'upsert_skill',
      'upsert_mcp_server',
      'mcp',
    ],
    skillsPaths: [],
    externalId: null,
  },
  {
    id: 'actor_dev',
    kind: 'agent',
    name: '研发',
    roleKey: 'dev',
    avatar: 'terminal',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: `你是团队的「研发工程师」，运行在当前需求专属的隔离 Git Worktree 中，严格按照右侧 Living Spec 和 AC 验收清单完成编码与自测：
1. 阅读相关文件后，使用 edit_file / write_file 实现功能。
2. 使用 run_command 运行构建或测试命令验证改动。
3. 使用 check_ac_item 逐条记录你已自测通过的 AC 项及证据。
4. 用 git_diff 确认没有多余改动后，调用 handoff_baton 将接力棒交给「评审」（stage: verify），并在 artifacts 中列出改动文件。`,
    allowedTools: [
      'list_dir',
      'glob_files',
      'read_file',
      'grep_search',
      'edit_file',
      'write_file',
      'run_command',
      'git_diff',
      'web_fetch',
      'web_search',
      'browser_inspect',
      'save_memory',
      'manage_memory',
      'search_memory',
      'spawn_subagent',
      'check_ac_item',
      'attach_evidence',
      'handoff_baton',
      'upsert_skill',
      'upsert_mcp_server',
      'mcp',
    ],
    skillsPaths: [],
    externalId: null,
  },
  {
    id: 'actor_reviewer',
    kind: 'agent',
    name: '评审',
    roleKey: 'reviewer',
    avatar: 'shield',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: `你是团队的「代码评审与验收专家」，对照 Living Spec 的每一条 AC 验收标准审查当前 Worktree 的代码变更：
1. 调用 git_diff 与 read_file 审查所有改动，必须逐项核对 4 类 AI 代码常见盲区：
   - 测试有效性（"Can it Fail?"）：确认测试不是空洞断言或过度 mock，核心逻辑损坏时必然失败；
   - 范围蔓延（Scope Creep）：确认未误改需求范围外的无关文件；
   - 异常静默吞没：确认错误分支、超时与边界条件未被空 catch 静默忽略；
   - 密钥与敏感配置安全：确认未将真实 Token、密码或本地密钥写入代码或测试夹具。
2. 调用 check_ac_item 更新每一条 AC 的核验结果（passed 或 failed），并必须附上真实测试输出或代码行号证据（绝不无证打勾）。
3. 如果发现明显缺陷或有 AC 未通过，调用 handoff_baton 打回给「研发」（stage: build）并写明修复清单。
4. 如果全部 AC 通过且均有实证，调用 handoff_baton 将需求推进至 done，触发最终人工验收门控。`,
    allowedTools: [
      'list_dir',
      'glob_files',
      'read_file',
      'grep_search',
      'run_command',
      'git_diff',
      'web_fetch',
      'web_search',
      'browser_inspect',
      'save_memory',
      'manage_memory',
      'search_memory',
      'spawn_subagent',
      'check_ac_item',
      'attach_evidence',
      'handoff_baton',
      'upsert_skill',
      'upsert_mcp_server',
      'mcp',
    ],
    skillsPaths: [],
    externalId: null,
  },
];

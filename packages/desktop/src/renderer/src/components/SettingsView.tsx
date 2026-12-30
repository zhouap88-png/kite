import { desktop } from '../utils/platform';
import { RoleRuntimeNotice, usesDemoDefault } from './RoleRuntimeNotice';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isImeComposingEvent } from '../utils/ime';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Check,
  Cpu,
  Download,
  FolderGit2,
  FolderOpen,
  Hand,
  Link2,
  Loader2,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  Actor,
  AppSettings,
  ModelProfile,
  PermissionMode,
  StarterTemplateId,
  StarterTemplateMeta,
  Workspace,
} from '@relay-space/core/shared';
import { RoleAvatarBadge } from './SFIcons';
import { SegmentedControl } from './ui';

type SettingsTab =
  | 'general'
  | 'models'
  | 'skills'
  | 'mcp'
  | 'notifications'
  | 'agents'
  | 'integrations'
  | 'workspace';

interface LoadedSkillItem {
  name: string;
  description: string;
  filePath: string;
  content: string;
  baseDir: string;
  sourceDir: string;
  resources: string[];
  originUrl?: string;
  canRefresh?: boolean;
}

interface McpServerItem {
  name: string;
  sourceFile: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

interface SettingsViewProps {
  settings: AppSettings;
  actors: Actor[];
  activeWorkspace: Workspace | null;
  initialTab?: SettingsTab;
  onSave: (partial: Partial<AppSettings>) => Promise<void>;
  onOpenRolesModal: () => void;
  onBack: () => void;
}

const PROVIDER_LABELS: Record<ModelProfile['provider'], string> = {
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  openai_compatible: 'OpenAI 兼容 / 中转 / Ollama',
  demo: '内置 Demo（零 Key）',
};

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ id: SettingsTab; label: string; icon: typeof SlidersHorizontal; keywords: string }>;
}> = [
  {
    group: '账户与偏好',
    items: [
      { id: 'general', label: '常规', icon: SlidersHorizontal, keywords: '常规 权限 快捷键 用户名 enter' },
      { id: 'notifications', label: '通知', icon: Bell, keywords: '通知 提醒 桌面' },
    ],
  },
  {
    group: '核心能力',
    items: [
      { id: 'models', label: '模型管理', icon: Cpu, keywords: '模型 api key claude openai deepseek provider' },
      { id: 'skills', label: 'Skill 技能库', icon: BookOpen, keywords: 'skill 技能 规范 prompt md' },
      { id: 'mcp', label: 'MCP 服务', icon: Plug, keywords: 'mcp 工具 server stdio http' },
      { id: 'agents', label: '智能体与角色', icon: Users, keywords: '智能体 角色 agent prompt' },
    ],
  },
  {
    group: '连接与环境',
    items: [
      { id: 'integrations', label: '飞书与协同', icon: Link2, keywords: '飞书 同步 sync feishu' },
      { id: 'workspace', label: '工作区与 Git', icon: FolderGit2, keywords: '工作区 git worktree 分支' },
    ],
  },
];

function makeId() {
  return `mp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  actors,
  activeWorkspace,
  initialTab = 'general',
  onSave,
  onOpenRolesModal,
  onBack,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [query, setQuery] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const demoDefault = usesDemoDefault(settings);

  // Derive editable model profiles (auto-include legacy single model if profiles list is empty and apiKey set)
  const profiles: ModelProfile[] = useMemo(() => {
    if (settings.modelProfiles && settings.modelProfiles.length > 0) {
      return settings.modelProfiles;
    }
    if (settings.provider !== 'demo' && (settings.apiKey || settings.defaultModel)) {
      return [
        {
          id: 'mp_default_migrated',
          name: settings.defaultModel || '默认模型',
          provider: settings.provider,
          modelId: settings.defaultModel,
          apiKey: settings.apiKey,
          baseUrl: settings.baseUrl,
        },
      ];
    }
    return [];
  }, [settings]);

  // Model editor form state
  const [editingProfile, setEditingProfile] = useState<ModelProfile | null>(null);
  const [isAddingModel, setIsAddingModel] = useState(false);

  // Skills & MCP state (loaded from active workspace)
  const [skills, setSkills] = useState<LoadedSkillItem[]>([]);
  const [editingSkill, setEditingSkill] = useState<{
    name: string;
    description: string;
    content: string;
    scope: 'global' | 'workspace';
  } | null>(null);
  const [importingSkill, setImportingSkill] = useState(false);
  const [skillImportScope, setSkillImportScope] = useState<'global' | 'workspace'>('global');
  const [skillImportUrl, setSkillImportUrl] = useState('');
  const [skillActionBusy, setSkillActionBusy] = useState<string | null>(null);
  const [skillActionError, setSkillActionError] = useState<string | null>(null);

  const [mcpServers, setMcpServers] = useState<McpServerItem[]>([]);
  const [editingMcp, setEditingMcp] = useState<{
    name: string;
    scope: 'global' | 'workspace';
    transport: 'stdio' | 'http';
    command: string;
    argsText: string;
    envText: string;
    url: string;
  } | null>(null);
  const [testingMcpName, setTestingMcpName] = useState<string | null>(null);
  const [mcpTestResult, setMcpTestResult] = useState<
    Record<string, { ok: boolean; tools: Array<{ name: string; description: string }>; error?: string }>
  >({});
  const [starterTemplates, setStarterTemplates] = useState<StarterTemplateMeta[]>([]);
  const [applyingTemplateId, setApplyingTemplateId] = useState<StarterTemplateId | null>(null);

  useEffect(() => {
    if (typeof window.relayApi.listStarterTemplates === 'function') {
      void window.relayApi.listStarterTemplates().then(setStarterTemplates).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!activeWorkspace?.id) {
      setSkills([]);
      setMcpServers([]);
      return;
    }
    void Promise.all([
      window.relayApi.listWorkspaceSkills(activeWorkspace.id),
      window.relayApi.listWorkspaceMcpConfigs(activeWorkspace.id),
    ]).then(([s, m]) => {
      setSkills(s);
      setMcpServers(m);
    });
  }, [activeWorkspace?.id]);

  // General & integration local fields
  const [displayName, setDisplayName] = useState(settings.userDisplayName || '我');
  const [feishuEnabled, setFeishuEnabled] = useState(settings.feishuEnabled);
  const [feishuWebhookUrl, setFeishuWebhookUrl] = useState(settings.feishuWebhookUrl || '');
  const [feishuSignSecret, setFeishuSignSecret] = useState(settings.feishuSignSecret || '');
  const [feishuVerificationToken, setFeishuVerificationToken] = useState(
    settings.feishuVerificationToken || ''
  );
  const [feishuAppId, setFeishuAppId] = useState(settings.feishuAppId);
  const [feishuAppSecret, setFeishuAppSecret] = useState(settings.feishuAppSecret);
  const [feishuConnectionMode, setFeishuConnectionMode] = useState<'webhook' | 'websocket'>(
    settings.feishuConnectionMode ?? 'websocket'
  );
  const [feishuGroupOwnerToolsOnly, setFeishuGroupOwnerToolsOnly] = useState<boolean>(
    settings.feishuGroupOwnerToolsOnly !== false
  );
  const [syncServerUrl, setSyncServerUrl] = useState(settings.syncServerUrl);
  const [memoryProxyEnabled, setMemoryProxyEnabled] = useState<boolean>(
    Boolean(settings.memoryProxy?.enabled)
  );
  const [memoryProxyUserKey, setMemoryProxyUserKey] = useState<string>(
    settings.memoryProxy?.userKey ?? ''
  );
  const [memoryProxyTeamId, setMemoryProxyTeamId] = useState<string>(
    settings.memoryProxy?.teamId ?? ''
  );

  const escStateRef = useRef({
    onBack,
    hasEditingProfile: Boolean(editingProfile),
    hasEditingSkill: Boolean(editingSkill),
    hasEditingMcp: Boolean(editingMcp),
  });
  escStateRef.current = {
    onBack,
    hasEditingProfile: Boolean(editingProfile),
    hasEditingSkill: Boolean(editingSkill),
    hasEditingMcp: Boolean(editingMcp),
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isImeComposingEvent(e) || e.defaultPrevented) return;
      // Do not exit SettingsView if an upper modal (e.g. RolesManagerModal) is currently mounted
      if (document.querySelector('[data-modal-backdrop="true"]')) return;
      if (escStateRef.current.hasEditingProfile) {
        setEditingProfile(null);
        setIsAddingModel(false);
        return;
      }
      if (escStateRef.current.hasEditingSkill) {
        setEditingSkill(null);
        return;
      }
      if (escStateRef.current.hasEditingMcp) {
        setEditingMcp(null);
        return;
      }
      escStateRef.current.onBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  };

  const persistPatch = async (patch: Partial<AppSettings>, message?: string) => {
    await onSave(patch);
    if (message) showToast(message);
  };

  const openAddModel = () => {
    setIsAddingModel(true);
    setEditingProfile({
      id: makeId(),
      name: '',
      provider: 'anthropic',
      modelId: 'claude-sonnet-4-20250514',
      apiKey: '',
      baseUrl: '',
    });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProfile || !editingProfile.modelId.trim()) return;
    const normalized: ModelProfile = {
      ...editingProfile,
      name: editingProfile.name.trim() || editingProfile.modelId.trim(),
      modelId: editingProfile.modelId.trim(),
      apiKey: editingProfile.apiKey.trim(),
      baseUrl: editingProfile.baseUrl.trim(),
    };
    const exists = profiles.some((p) => p.id === normalized.id);
    const nextProfiles = exists
      ? profiles.map((p) => (p.id === normalized.id ? normalized : p))
      : [...profiles, normalized];
    const shouldActivate = !settings.activeModelProfileId || nextProfiles.length === 1 || settings.activeModelProfileId === normalized.id;

    await persistPatch(
      {
        modelProfiles: nextProfiles,
        ...(shouldActivate
          ? {
              activeModelProfileId: normalized.id,
              provider: normalized.provider,
              defaultModel: normalized.modelId,
              apiKey: normalized.apiKey,
              baseUrl: normalized.baseUrl,
            }
          : {}),
      },
      exists ? `已更新模型「${normalized.name}」` : `已添加模型「${normalized.name}」`
    );
    setEditingProfile(null);
    setIsAddingModel(false);
  };

  const handleActivateProfile = async (profile: ModelProfile) => {
    await persistPatch(
      {
        modelProfiles: profiles,
        activeModelProfileId: profile.id,
        provider: profile.provider,
        defaultModel: profile.modelId,
        apiKey: profile.apiKey,
        baseUrl: profile.baseUrl,
      },
      `已切换默认模型为「${profile.name}」`
    );
  };

  const handleDeleteProfile = async (id: string) => {
    const nextProfiles = profiles.filter((p) => p.id !== id);
    const wasActive = settings.activeModelProfileId === id;
    const fallback = nextProfiles[0];
    await persistPatch(
      {
        modelProfiles: nextProfiles,
        ...(wasActive
          ? fallback
            ? {
                activeModelProfileId: fallback.id,
                provider: fallback.provider,
                defaultModel: fallback.modelId,
                apiKey: fallback.apiKey,
                baseUrl: fallback.baseUrl,
              }
            : {
                activeModelProfileId: '',
                provider: 'demo',
              }
          : {}),
      },
      '已删除模型配置'
    );
  };

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NAV_GROUPS;
    return NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter(
        (item) => item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q)
      ),
    })).filter((g) => g.items.length > 0);
  }, [query]);

  const isStrictOrg = settings.orgSecurityPosture === 'strict';
  const currentMode: PermissionMode = isStrictOrg
    ? 'ask_every_time'
    : (settings.permissionMode ?? 'auto_approve');

  return (
    <div className="flex h-screen w-full text-ink">
      {/* Left Settings Navigation — Flush macOS Translucent Sidebar */}
      <aside className="flex w-[240px] shrink-0 flex-col border-r border-black/[0.06] bg-white/45 backdrop-blur-2xl">
        <div className="drag-region h-10 shrink-0" />

        <div className="px-3 pb-3">
          <button
            type="button"
            onClick={onBack}
            className="no-drag inline-flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[13px] font-medium text-zinc-600 transition hover:bg-black/[0.05] hover:text-ink active:scale-95"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.6} />
            <span>返回应用</span>
          </button>

          <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-white/65 px-2.5 py-1.5 ring-1 ring-black/[0.06]">
            <Search className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.6} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索设置..."
              className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink outline-none placeholder:text-zinc-400"
            />
          </div>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-3 pb-6">
          {filteredGroups.map((g) => (
            <div key={g.group}>
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-zinc-400">{g.group}</div>
              <div className="space-y-0.5">
                {g.items.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[13px] transition-all duration-150 ${
                        active
                          ? 'bg-white/85 font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.05]'
                          : 'font-medium text-zinc-600 hover:bg-black/[0.04] hover:text-ink'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" strokeWidth={1.55} />
                        <span>{item.label}</span>
                      </span>
                      {item.id === 'models' && (
                        <span className="rounded-full bg-black/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                          {profiles.length}
                        </span>
                      )}
                      {item.id === 'skills' && (
                        <span className="rounded-full bg-black/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                          {skills.length}
                        </span>
                      )}
                      {item.id === 'mcp' && (
                        <span className="rounded-full bg-black/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                          {mcpServers.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      {/* Right Settings Content — Full-Bleed Crisp White Canvas */}
      <main className="relative flex-1 overflow-y-auto bg-white">
        <div className="drag-region sticky top-0 z-10 h-9 bg-white/85 backdrop-blur-md" />

        {toast && (
          <div className="fixed right-6 top-6 z-50 animate-pop-in rounded-full bg-ink px-4 py-2 text-[12px] font-medium text-white shadow-pop">
            {toast}
          </div>
        )}

        <div className="mx-auto max-w-2xl px-8 pb-16 pt-2">
          {/* ── General ── */}
          {tab === 'general' && (
            <div key="general" className="animate-panel-in space-y-6">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight text-ink">常规</h1>
                <p className="mt-1 text-[13px] text-zinc-500">
                  配置 Agent 执行权限、消息发送习惯与个人显示信息。
                </p>
              </div>

              {/* Permissions Card */}
              <section className="space-y-2.5">
                <h2 className="text-[13px] font-semibold text-ink">执行权限</h2>
                <div className="divide-y divide-black/[0.05] overflow-hidden rounded-[18px] bg-canvas ring-1 ring-black/[0.06]">
                  {(
                    [
                      {
                        mode: 'ask_every_time' as PermissionMode,
                        title: '每次询问',
                        desc: '执行命令、修改 Workspace 文件或高风险操作前，始终询问',
                        icon: Hand,
                      },
                      {
                        mode: 'auto_approve' as PermissionMode,
                        title: '自动审批（推荐）',
                        desc: '工作区读写与安全命令自动放行，仅在检测到潜在风险时询问',
                        icon: Shield,
                      },
                      {
                        mode: 'full_access' as PermissionMode,
                        title: '完全访问',
                        desc: '不再询问，可自由访问你的工作区文件、终端和网络',
                        icon: ShieldAlert,
                        danger: true,
                      },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = currentMode === opt.mode;
                    const lockedByOrg = isStrictOrg && opt.mode !== 'ask_every_time';
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        disabled={lockedByOrg}
                        onClick={() =>
                          !lockedByOrg &&
                          void persistPatch({ permissionMode: opt.mode }, `权限已切换为「${opt.title}」`)
                        }
                        className={`flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left transition ${
                          lockedByOrg
                            ? 'cursor-not-allowed opacity-45'
                            : active
                              ? 'danger' in opt && opt.danger
                                ? 'bg-[#f6ede8]'
                                : 'bg-white'
                              : 'hover:bg-white/60'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <Icon
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              'danger' in opt && opt.danger ? 'text-[#9a411f]' : 'text-zinc-500'
                            }`}
                            strokeWidth={1.6}
                          />
                          <div>
                            <div
                              className={`text-[13.5px] font-medium ${
                                active && 'danger' in opt && opt.danger
                                  ? 'text-[#9a411f]'
                                  : 'text-ink'
                              }`}
                            >
                              {opt.title}
                            </div>
                            <div className="mt-0.5 text-[12px] text-zinc-500">{opt.desc}</div>
                          </div>
                        </div>
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            active
                              ? 'danger' in opt && opt.danger
                                ? 'border-[#9a411f] bg-[#9a411f] text-white'
                                : 'border-ink bg-ink text-white'
                              : 'border-black/15 bg-white'
                          }`}
                        >
                          {active && <Check className="h-3 w-3" strokeWidth={2.5} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Data Privacy & Org Security Baseline (M2 & M6) */}
              <section className="space-y-2.5">
                <h2 className="text-[13px] font-semibold text-ink">企业安全与隐私防线</h2>
                <div className="divide-y divide-black/[0.05] rounded-[18px] bg-canvas ring-1 ring-black/[0.06]">
                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div>
                      <div className="text-[13.5px] font-medium text-ink">
                        出站敏感数据自动脱敏（PII 网关）
                      </div>
                      <div className="mt-0.5 text-[12px] text-zinc-500">
                        发往外部模型前自动掩码 API Key、大陆 11 位手机号与 18 位身份证（含国标校验位核验，不影响本地写盘）
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.piiRedactionEnabled !== false}
                      onChange={(e) =>
                        void persistPatch(
                          { piiRedactionEnabled: e.target.checked },
                          e.target.checked ? '已开启出站 PII 自动脱敏' : '已关闭出站 PII 自动脱敏（仅建议内网私有模型使用）'
                        )
                      }
                      className="h-4 w-4 cursor-pointer accent-ink"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div>
                      <div className="text-[13.5px] font-medium text-ink">
                        组织级单调安全基线（Strict Posture）
                      </div>
                      <div className="mt-0.5 text-[12px] text-zinc-500">
                        开启后强制锁定「每次询问」审批底线，禁止切至免审批完全访问
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.orgSecurityPosture === 'strict'}
                      onChange={(e) =>
                        void persistPatch(
                          {
                            orgSecurityPosture: e.target.checked ? 'strict' : 'auto',
                            ...(e.target.checked ? { permissionMode: 'ask_every_time' } : {}),
                          },
                          e.target.checked ? '已启用组织严格安全基线' : '已恢复弹性安全基线'
                        )
                      }
                      className="h-4 w-4 cursor-pointer accent-ink"
                    />
                  </div>
                </div>
              </section>

              {/* Input Box Preferences */}
              <section className="space-y-2.5">
                <h2 className="text-[13px] font-semibold text-ink">输入框与个人资料</h2>
                <div className="divide-y divide-black/[0.05] rounded-[18px] bg-canvas ring-1 ring-black/[0.06]">
                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div>
                      <div className="text-[13.5px] font-medium text-ink">发送消息快捷键</div>
                      <div className="mt-0.5 text-[12px] text-zinc-500">
                        选择群聊输入框中按下哪个按键直接发送消息
                      </div>
                    </div>
                    <div className="w-[180px] shrink-0">
                      <SegmentedControl
                        options={[
                          { key: 'enter', label: 'Enter' },
                          { key: 'cmd_enter', label: desktop.send },
                        ]}
                        value={settings.sendKey ?? 'enter'}
                        onChange={(v) =>
                          void persistPatch({ sendKey: v }, `发送快捷键已设为 ${v === 'enter' ? 'Enter' : desktop.send}`)
                        }
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div>
                      <div className="text-[13.5px] font-medium text-ink">我的显示名称</div>
                      <div className="mt-0.5 text-[12px] text-zinc-500">
                        在需求群聊与交付报告中展示的署名
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="input-field w-40 rounded-xl px-3 py-1.5 text-[13px] text-ink outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void persistPatch({ userDisplayName: displayName.trim() || '我' }, '已保存显示名称')
                        }
                        className="btn-primary rounded-full px-3.5 py-1.5 text-[12px] font-medium"
                      >
                        保存
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* ── Multi-Model Management ── */}
          {tab === 'models' && (
            <div key="models" className="animate-panel-in space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h1 className="text-[22px] font-semibold tracking-tight text-ink">模型管理</h1>
                  <p className="mt-1 text-[13px] text-zinc-500">
                    支持同时配置多个模型与中转端点，在群聊输入框底部随时一键切换。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddModel}
                  className="btn-primary inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-medium"
                >
                  <Plus className="h-4 w-4" strokeWidth={1.8} />
                  <span>添加模型</span>
                </button>
              </div>

              {/* Add / Edit Model Form */}
              {editingProfile && (
                <form
                  onSubmit={(e) => void handleSaveProfile(e)}
                  className="animate-pop-in space-y-3.5 rounded-[20px] bg-canvas p-5 ring-1 ring-black/[0.08]"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold text-ink">
                      {isAddingModel ? '新增模型配置' : `编辑模型：${editingProfile.name}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProfile(null);
                        setIsAddingModel(false);
                      }}
                      className="text-[12px] text-zinc-400 hover:text-ink"
                    >
                      取消
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                        显示名称
                      </label>
                      <input
                        value={editingProfile.name}
                        onChange={(e) =>
                          setEditingProfile({ ...editingProfile, name: e.target.value })
                        }
                        placeholder="如：Claude Sonnet 主力 / DeepSeek"
                        className="input-field w-full rounded-xl px-3 py-2 text-[13px] text-ink outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                        模型提供方 (Provider)
                      </label>
                      <select
                        value={editingProfile.provider}
                        onChange={(e) =>
                          setEditingProfile({
                            ...editingProfile,
                            provider: e.target.value as ModelProfile['provider'],
                          })
                        }
                        className="input-field w-full rounded-xl px-3 py-2 text-[13px] text-ink outline-none"
                      >
                        {Object.entries(PROVIDER_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                      Model ID *
                    </label>
                    <input
                      required
                      value={editingProfile.modelId}
                      onChange={(e) =>
                        setEditingProfile({ ...editingProfile, modelId: e.target.value })
                      }
                      placeholder="claude-sonnet-4-20250514 / gpt-4o / deepseek-chat"
                      className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12.5px] text-ink outline-none"
                    />
                  </div>

                  {editingProfile.provider !== 'demo' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                          API Key
                        </label>
                        <input
                          type="password"
                          value={editingProfile.apiKey}
                          onChange={(e) =>
                            setEditingProfile({ ...editingProfile, apiKey: e.target.value })
                          }
                          placeholder="sk-..."
                          className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12.5px] text-ink outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                          Base URL（中转/本地可选）
                        </label>
                        <input
                          value={editingProfile.baseUrl}
                          onChange={(e) =>
                            setEditingProfile({ ...editingProfile, baseUrl: e.target.value })
                          }
                          placeholder="https://api.deepseek.com/v1"
                          className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12.5px] text-ink outline-none"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProfile(null);
                        setIsAddingModel(false);
                      }}
                      className="btn-soft rounded-full px-4 py-1.5 text-[12px] font-medium"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="btn-primary rounded-full px-5 py-1.5 text-[12px] font-medium"
                    >
                      保存模型
                    </button>
                  </div>
                </form>
              )}

              {/* Configured Models List */}
              <div className="space-y-2.5">
                {profiles.map((p) => {
                  const isActive =
                    settings.activeModelProfileId === p.id ||
                    (!settings.activeModelProfileId &&
                      settings.provider === p.provider &&
                      settings.defaultModel === p.modelId);
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between gap-4 rounded-[18px] p-4 transition-all ${
                        isActive
                          ? 'bg-white shadow-card ring-1 ring-ink/15'
                          : 'bg-canvas ring-1 ring-black/[0.06] hover:bg-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Sparkles className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.6} />
                          <span className="truncate text-[14px] font-semibold text-ink">
                            {p.name}
                          </span>
                          <span className="rounded-full bg-inset px-2 py-0.5 text-[10.5px] font-medium text-zinc-500">
                            {PROVIDER_LABELS[p.provider]}
                          </span>
                          {isActive && (
                            <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10.5px] font-medium text-success">
                              当前默认
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11.5px] text-zinc-500">
                          <span>{p.modelId}</span>
                          {p.baseUrl && <span className="truncate text-zinc-400">{p.baseUrl}</span>}
                          <span>{p.apiKey ? 'Key 已配置' : '未填 Key'}</span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => void handleActivateProfile(p)}
                            className="btn-soft rounded-full px-3 py-1 text-[11.5px] font-medium"
                          >
                            设为默认
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setIsAddingModel(false);
                            setEditingProfile(p);
                          }}
                          title="编辑模型"
                          className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-black/[0.05] hover:text-ink"
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.6} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteProfile(p.id)}
                          title="删除模型"
                          className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-danger-soft hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {/* Built-in Demo Mode Card */}
                <RoleRuntimeNotice actors={actors} onOpenRoles={onOpenRolesModal} />
                <div
                  className={`flex items-center justify-between gap-4 rounded-[18px] p-4 ring-1 ${
                    demoDefault
                      ? 'bg-white shadow-card ring-ink/15'
                      : 'bg-canvas ring-black/[0.06]'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[13.5px] font-semibold text-ink">
                        内置 Demo 模式
                      </span>
                      {demoDefault && (
                        <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10.5px] font-medium text-success">
                          当前默认
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[12px] text-zinc-500">
                      默认角色用脚本模拟对话。单独绑定的 CLI 或模型仍会被调用，项目检查也会实际执行。
                    </p>
                  </div>
                  {!demoDefault && (
                    <button
                      type="button"
                      onClick={() =>
                        void persistPatch(
                          { provider: 'demo', activeModelProfileId: '' },
                          '内置模型已切换为 Demo，角色绑定保持不变'
                        )
                      }
                      className="btn-soft shrink-0 rounded-full px-3 py-1 text-[11.5px] font-medium"
                    >
                      切换体验
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ── Skills Library Management ── */}
          {tab === 'skills' && (
            <div key="skills" className="animate-panel-in space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h1 className="text-[22px] font-semibold tracking-tight text-ink">
                    Skill 技能库
                  </h1>
                  <p className="mt-1 text-[13px] text-zinc-500">
                    同时支持<strong>用户级全局</strong>（<code className="font-mono">~/.kite/skills</code>{' '}
                    / <code className="font-mono">~/.claude/skills</code>）与
                    <strong>仓库级</strong>（<code className="font-mono">.kite/skills</code> /{' '}
                    <code className="font-mono">.claude/skills</code> /{' '}
                    <code className="font-mono">.agents/skills</code>），采用渐进式披露按需加载。
                  </p>
                </div>
                {activeWorkspace && (
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      data-testid="open-import-skill-btn"
                      onClick={() => {
                        setSkillActionError(null);
                        setEditingSkill(null);
                        setImportingSkill((v) => !v);
                      }}
                      className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] font-medium"
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.8} />
                      <span>导入 Skill</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImportingSkill(false);
                        setEditingSkill({
                          name: '',
                          description: '',
                          content: '## 适用场景\n\n## 执行规范\n- ',
                          scope: 'global',
                        });
                      }}
                      className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-medium"
                    >
                      <Plus className="h-4 w-4" strokeWidth={1.8} />
                      <span>新建 Skill</span>
                    </button>
                  </div>
                )}
              </div>

              {importingSkill && activeWorkspace && (
                <div
                  data-testid="import-skill-panel"
                  className="animate-pop-in space-y-3.5 rounded-[20px] bg-canvas p-5 ring-1 ring-black/[0.08]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-semibold text-ink">
                      导入已有 Skill（保留附属 references / scripts）
                    </span>
                    <div className="flex items-center gap-3">
                      <div className="w-[220px]">
                        <SegmentedControl
                          options={[
                            { key: 'global', label: '全局 (~/.kite)' },
                            { key: 'workspace', label: '当前仓库' },
                          ]}
                          value={skillImportScope}
                          onChange={(s) => setSkillImportScope(s)}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setImportingSkill(false)}
                        className="text-[12px] text-zinc-400 hover:text-ink"
                      >
                        收起
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={skillActionBusy !== null}
                      onClick={async () => {
                        setSkillActionError(null);
                        setSkillActionBusy('dir');
                        try {
                          const res = await window.relayApi.pickAndImportSkill({
                            workspaceId: activeWorkspace.id,
                            mode: 'directory',
                            scope: skillImportScope,
                          });
                          if (res.imported) {
                            setSkills(res.skills);
                            setImportingSkill(false);
                            showToast(`已从文件夹导入 Skill「${res.skillName ?? ''}」`);
                          }
                        } catch (err) {
                          setSkillActionError(err instanceof Error ? err.message : String(err));
                        } finally {
                          setSkillActionBusy(null);
                        }
                      }}
                      className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
                    >
                      <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>选择本地文件夹</span>
                    </button>

                    <button
                      type="button"
                      disabled={skillActionBusy !== null}
                      onClick={async () => {
                        setSkillActionError(null);
                        setSkillActionBusy('archive');
                        try {
                          const res = await window.relayApi.pickAndImportSkill({
                            workspaceId: activeWorkspace.id,
                            mode: 'archive',
                            scope: skillImportScope,
                          });
                          if (res.imported) {
                            setSkills(res.skills);
                            setImportingSkill(false);
                            showToast(`已从压缩包导入 Skill「${res.skillName ?? ''}」`);
                          }
                        } catch (err) {
                          setSkillActionError(err instanceof Error ? err.message : String(err));
                        } finally {
                          setSkillActionBusy(null);
                        }
                      }}
                      className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>选择 .zip / .skill 压缩包</span>
                    </button>
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!skillImportUrl.trim()) return;
                      setSkillActionError(null);
                      setSkillActionBusy('url');
                      try {
                        const res = await window.relayApi.importSkillFromUrl({
                          workspaceId: activeWorkspace.id,
                          url: skillImportUrl.trim(),
                          scope: skillImportScope,
                        });
                        setSkills(res.skills);
                        setSkillImportUrl('');
                        setImportingSkill(false);
                        showToast(`已从远程链接导入 Skill「${res.skillName}」（支持后续一键同步更新）`);
                      } catch (err) {
                        setSkillActionError(err instanceof Error ? err.message : String(err));
                      } finally {
                        setSkillActionBusy(null);
                      }
                    }}
                    className="flex items-center gap-2 border-t border-black/[0.06] pt-3"
                  >
                    <input
                      value={skillImportUrl}
                      onChange={(e) => setSkillImportUrl(e.target.value)}
                      placeholder="粘贴 GitHub / GitLab 目录链接或 SKILL.md 链接（如 https://github.com/org/repo/tree/main/skills/my-skill）"
                      className="input-field flex-1 rounded-xl px-3 py-2 font-mono text-[12px] text-ink outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!skillImportUrl.trim() || skillActionBusy !== null}
                      className="btn-primary inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[12px] font-medium"
                    >
                      {skillActionBusy === 'url' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>链接导入</span>
                    </button>
                  </form>

                  {skillActionError && (
                    <div className="rounded-xl bg-danger-soft px-3 py-2 text-[12px] text-danger">
                      {skillActionError}
                    </div>
                  )}
                </div>
              )}

              {editingSkill && activeWorkspace && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!editingSkill.name.trim()) return;
                    const updated = await window.relayApi.saveWorkspaceSkill({
                      workspaceId: activeWorkspace.id,
                      ...editingSkill,
                    });
                    setSkills(updated);
                    setEditingSkill(null);
                    showToast(
                      `已保存 Skill「${editingSkill.name.trim()}」到 ${
                        editingSkill.scope === 'global' ? '~/.kite/skills/' : '.kite/skills/'
                      }`
                    );
                  }}
                  className="animate-pop-in space-y-3 rounded-[20px] bg-canvas p-5 ring-1 ring-black/[0.08]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-semibold text-ink">编辑 Skill (SKILL.md)</span>
                    <div className="flex items-center gap-3">
                      <div className="w-[220px]">
                        <SegmentedControl
                          options={[
                            { key: 'global', label: '全局 (~/.kite)' },
                            { key: 'workspace', label: '当前仓库' },
                          ]}
                          value={editingSkill.scope}
                          onChange={(scope) => setEditingSkill({ ...editingSkill, scope })}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingSkill(null)}
                        className="text-[12px] text-zinc-400 hover:text-ink"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                        技能名称 *
                      </label>
                      <input
                        required
                        value={editingSkill.name}
                        onChange={(e) => setEditingSkill({ ...editingSkill, name: e.target.value })}
                        placeholder="如：api-design / release-check"
                        className="input-field w-full rounded-xl px-3 py-2 text-[13px] text-ink outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                        一句话简介（注入索引，决定何时触发）
                      </label>
                      <input
                        value={editingSkill.description}
                        onChange={(e) =>
                          setEditingSkill({ ...editingSkill, description: e.target.value })
                        }
                        placeholder="何时需要 Agent 调用 read_skill 读取本技能"
                        className="input-field w-full rounded-xl px-3 py-2 text-[13px] text-ink outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                      技能正文 (Markdown)
                    </label>
                    <textarea
                      rows={8}
                      value={editingSkill.content}
                      onChange={(e) =>
                        setEditingSkill({ ...editingSkill, content: e.target.value })
                      }
                      className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12px] leading-relaxed text-ink outline-none"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingSkill(null)}
                      className="btn-soft rounded-full px-4 py-1.5 text-[12px] font-medium"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="btn-primary rounded-full px-5 py-1.5 text-[12px] font-medium"
                    >
                      {editingSkill.scope === 'global' ? '保存到全局 ~/.kite/skills' : '保存到当前仓库 .kite/skills'}
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2.5">
                {skills.length === 0 ? (
                  <div className="rounded-[18px] border border-dashed border-black/[0.1] bg-canvas p-8 text-center text-[13px] text-zinc-400">
                    当前仓库尚未发现 Skill，点击右上角「新建 Skill」即可创建第一个团队规范技能。
                  </div>
                ) : (
                  skills.map((s) => {
                    const isKiteOwned =
                      s.sourceDir === '.kite/skills' || s.sourceDir === '~/.kite/skills';
                    return (
                      <div
                        key={s.filePath}
                        className="flex items-start justify-between gap-4 rounded-[18px] bg-canvas p-4 ring-1 ring-black/[0.06] transition hover:bg-white"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <BookOpen className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.6} />
                            <span className="text-[14px] font-semibold text-ink">{s.name}</span>
                            <span className="rounded-full bg-inset px-2 py-0.5 font-mono text-[10px] text-zinc-500">
                              {s.sourceDir}
                            </span>
                            {s.resources.length > 0 && (
                              <span className="rounded-full bg-info-soft px-2 py-0.5 text-[10px] text-info">
                                {s.resources.length} 个附属资源
                              </span>
                            )}
                            {s.originUrl && (
                              <span
                                title={s.originUrl}
                                className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700"
                              >
                                已关联远程来源
                              </span>
                            )}
                          </div>
                          {s.description && (
                            <p className="mt-1 text-[12.5px] text-zinc-600">{s.description}</p>
                          )}
                          <div className="mt-1 truncate font-mono text-[11px] text-zinc-400">
                            {s.filePath}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {isKiteOwned && s.canRefresh && activeWorkspace && (
                            <button
                              type="button"
                              disabled={skillActionBusy === s.filePath}
                              onClick={async () => {
                                setSkillActionBusy(s.filePath);
                                try {
                                  const res = await window.relayApi.refreshWorkspaceSkill({
                                    workspaceId: activeWorkspace.id,
                                    filePath: s.filePath,
                                  });
                                  setSkills(res.skills);
                                  showToast(`已从远程来源同步更新「${res.skillName}」`);
                                } catch (err) {
                                  showToast(
                                    `同步失败：${err instanceof Error ? err.message : String(err)}`
                                  );
                                } finally {
                                  setSkillActionBusy(null);
                                }
                              }}
                              title={`从 ${s.originUrl ?? '远程来源'} 拉取最新版本`}
                              className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-600 ring-1 ring-black/[0.06] transition hover:text-ink"
                            >
                              <RefreshCw
                                className={`h-3 w-3 ${skillActionBusy === s.filePath ? 'animate-spin' : ''}`}
                                strokeWidth={1.7}
                              />
                              <span>同步更新</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setEditingSkill({
                                name: s.name,
                                description: s.description,
                                content: s.content,
                                scope: s.sourceDir.startsWith('~/') ? 'global' : 'workspace',
                              })
                            }
                            title={isKiteOwned ? '编辑 Skill' : '复制到 .kite/skills 并编辑'}
                            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-black/[0.05] hover:text-ink"
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.6} />
                          </button>
                          {isKiteOwned && activeWorkspace && (
                            <button
                              type="button"
                              onClick={async () => {
                                const updated = await window.relayApi.deleteWorkspaceSkill({
                                  workspaceId: activeWorkspace.id,
                                  filePath: s.filePath,
                                });
                                setSkills(updated);
                                showToast(`已删除 Skill「${s.name}」`);
                              }}
                              title="删除 Skill"
                              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-danger-soft hover:text-danger"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ── MCP Servers Management ── */}
          {tab === 'mcp' && (
            <div key="mcp" className="animate-panel-in space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h1 className="text-[22px] font-semibold tracking-tight text-ink">MCP 服务</h1>
                  <p className="mt-1 text-[13px] text-zinc-500">
                    支持用户级全局 <code className="font-mono">~/.kite/mcp.json</code>（所有仓库通用）与当前仓库{' '}
                    <code className="font-mono">.kite/mcp.json</code>，支持 stdio 与 HTTP/SSE 并可一键测试连通。
                  </p>
                </div>
                {activeWorkspace && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditingMcp({
                        name: '',
                        scope: 'global',
                        transport: 'http',
                        command: 'npx',
                        argsText: '-y @modelcontextprotocol/server-filesystem .',
                        envText: '',
                        url: '',
                      })
                    }
                    className="btn-primary inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-medium"
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.8} />
                    <span>添加 MCP</span>
                  </button>
                )}
              </div>

              {editingMcp && activeWorkspace && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!editingMcp.name.trim()) return;
                    const env: Record<string, string> = {};
                    for (const line of editingMcp.envText.split('\n')) {
                      const idx = line.indexOf('=');
                      if (idx > 0) {
                        const k = line.slice(0, idx).trim();
                        const v = line.slice(idx + 1).trim();
                        if (k) env[k] = v;
                      }
                    }
                    const updated = await window.relayApi.saveWorkspaceMcpServer({
                      workspaceId: activeWorkspace.id,
                      name: editingMcp.name.trim(),
                      scope: editingMcp.scope,
                      transport: editingMcp.transport,
                      command: editingMcp.command.trim(),
                      args: editingMcp.argsText.trim()
                        ? editingMcp.argsText.trim().split(/\s+/)
                        : [],
                      env,
                      url: editingMcp.url.trim(),
                    });
                    setMcpServers(updated);
                    const targetFile =
                      editingMcp.scope === 'global' ? '~/.kite/mcp.json' : '.kite/mcp.json';
                    setEditingMcp(null);
                    showToast(`已保存 MCP 服务「${editingMcp.name.trim()}」到 ${targetFile}`);
                  }}
                  className="animate-pop-in space-y-3 rounded-[20px] bg-canvas p-5 ring-1 ring-black/[0.08]"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold text-ink">配置 MCP 服务</span>
                    <button
                      type="button"
                      onClick={() => setEditingMcp(null)}
                      className="text-[12px] text-zinc-400 hover:text-ink"
                    >
                      取消
                    </button>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                      生效范围
                    </label>
                    <SegmentedControl
                      options={[
                        { key: 'global', label: '用户级全局 (~/.kite/mcp.json)' },
                        { key: 'workspace', label: '当前仓库 (.kite/mcp.json)' },
                      ]}
                      value={editingMcp.scope}
                      onChange={(scope) => setEditingMcp({ ...editingMcp, scope })}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                        服务名称 *
                      </label>
                      <input
                        required
                        value={editingMcp.name}
                        onChange={(e) => setEditingMcp({ ...editingMcp, name: e.target.value })}
                        placeholder="如：github / postgres / figma"
                        className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12.5px] text-ink outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                        传输协议
                      </label>
                      <select
                        value={editingMcp.transport}
                        onChange={(e) =>
                          setEditingMcp({
                            ...editingMcp,
                            transport: e.target.value as 'stdio' | 'http',
                          })
                        }
                        className="input-field w-full rounded-xl px-3 py-2 text-[13px] text-ink outline-none"
                      >
                        <option value="stdio">stdio（本地子进程）</option>
                        <option value="http">HTTP / SSE（远程端点）</option>
                      </select>
                    </div>
                  </div>

                  {editingMcp.transport === 'stdio' ? (
                    <>
                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                            Command *
                          </label>
                          <input
                            required
                            value={editingMcp.command}
                            onChange={(e) =>
                              setEditingMcp({ ...editingMcp, command: e.target.value })
                            }
                            placeholder="npx / uvx / node"
                            className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12.5px] text-ink outline-none"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                            Args（空格分隔）
                          </label>
                          <input
                            value={editingMcp.argsText}
                            onChange={(e) =>
                              setEditingMcp({ ...editingMcp, argsText: e.target.value })
                            }
                            placeholder="-y @modelcontextprotocol/server-..."
                            className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12.5px] text-ink outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                          环境变量（每行一个 KEY=VALUE，可选）
                        </label>
                        <textarea
                          rows={2}
                          value={editingMcp.envText}
                          onChange={(e) =>
                            setEditingMcp({ ...editingMcp, envText: e.target.value })
                          }
                          placeholder="GITHUB_TOKEN=ghp_..."
                          className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12px] text-ink outline-none"
                        />
                      </div>
                    </>
                  ) : (
                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                        MCP Endpoint URL *
                      </label>
                      <input
                        required
                        value={editingMcp.url}
                        onChange={(e) => setEditingMcp({ ...editingMcp, url: e.target.value })}
                        placeholder="https://mcp.example.com/sse"
                        className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12.5px] text-ink outline-none"
                      />
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingMcp(null)}
                      className="btn-soft rounded-full px-4 py-1.5 text-[12px] font-medium"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="btn-primary rounded-full px-5 py-1.5 text-[12px] font-medium"
                    >
                      {editingMcp.scope === 'global'
                        ? '保存到全局 ~/.kite/mcp.json'
                        : '保存到当前仓库 .kite/mcp.json'}
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2.5">
                {mcpServers.length === 0 ? (
                  <div className="rounded-[18px] border border-dashed border-black/[0.1] bg-canvas p-8 text-center text-[13px] text-zinc-400">
                    尚未配置 MCP 服务，点击右上角「添加 MCP」或在自由对话中直接让助手帮你安装用户级/仓库级 MCP。
                  </div>
                ) : (
                  mcpServers.map((srv) => {
                    const trusted =
                      srv.sourceFile === '.kite/mcp.json' ||
                      srv.sourceFile === '~/.kite/mcp.json';
                    const testKey = `${srv.sourceFile}:${srv.name}`;
                    const testRes = mcpTestResult[testKey] ?? mcpTestResult[srv.name];
                    const testing = testingMcpName === testKey;
                    return (
                      <div
                        key={`${srv.sourceFile}-${srv.name}`}
                        className="rounded-[18px] bg-canvas p-4 ring-1 ring-black/[0.06] transition hover:bg-white"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Plug className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.6} />
                              <span className="font-mono text-[13.5px] font-semibold text-ink">
                                {srv.name}
                              </span>
                              <span className="rounded-full bg-inset px-2 py-0.5 font-mono text-[10px] uppercase text-zinc-500">
                                {srv.transport}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                  trusted
                                    ? 'bg-success-soft text-success'
                                    : 'bg-warning-soft text-warning'
                                }`}
                              >
                                {srv.sourceFile === '~/.kite/mcp.json'
                                  ? '用户级全局 · ~/.kite/mcp.json'
                                  : trusted
                                    ? '工作区 · .kite/mcp.json'
                                    : `仅发现 (${srv.sourceFile})`}
                              </span>
                            </div>
                            <div className="mt-1 truncate font-mono text-[11.5px] text-zinc-500">
                              {srv.transport === 'http'
                                ? srv.url
                                : `${srv.command ?? ''} ${(srv.args ?? []).join(' ')}`.trim()}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {trusted && activeWorkspace ? (
                              <button
                                type="button"
                                disabled={testing}
                                onClick={async () => {
                                  setTestingMcpName(testKey);
                                  try {
                                    const res = await window.relayApi.testMcpServer({
                                      workspaceId: activeWorkspace.id,
                                      name: srv.name,
                                      sourceFile: srv.sourceFile,
                                    });
                                    setMcpTestResult((prev) => ({ ...prev, [testKey]: res }));
                                  } finally {
                                    setTestingMcpName(null);
                                  }
                                }}
                                className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-medium"
                              >
                                {testing && <Loader2 className="h-3 w-3 animate-spin" />}
                                <span>{testing ? '连接中...' : '测试连通'}</span>
                              </button>
                            ) : (
                              activeWorkspace && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const updated = await window.relayApi.saveWorkspaceMcpServer({
                                      workspaceId: activeWorkspace.id,
                                      name: srv.name,
                                      scope: 'workspace',
                                      transport: srv.transport,
                                      command: srv.command,
                                      args: srv.args,
                                      env: srv.env,
                                      url: srv.url,
                                      headers: srv.headers,
                                    });
                                    setMcpServers(updated);
                                    showToast(`已将「${srv.name}」导入并信任到 .kite/mcp.json`);
                                  }}
                                  className="btn-soft rounded-full px-3 py-1 text-[11.5px] font-medium"
                                >
                                  信任并导入
                                </button>
                              )
                            )}
                            {trusted && activeWorkspace && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const updated = await window.relayApi.deleteWorkspaceMcpServer({
                                    workspaceId: activeWorkspace.id,
                                    name: srv.name,
                                    sourceFile: srv.sourceFile,
                                  });
                                  setMcpServers(updated);
                                  showToast(`已移除 MCP 服务「${srv.name}」`);
                                }}
                                title="删除 MCP 服务"
                                className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-danger-soft hover:text-danger"
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                              </button>
                            )}
                          </div>
                        </div>

                        {testRes && (
                          <div
                            className={`mt-3 rounded-xl px-3 py-2 text-[11.5px] ${
                              testRes.ok
                                ? 'bg-success-soft text-success'
                                : 'bg-danger-soft text-danger'
                            }`}
                          >
                            {testRes.ok ? (
                              <div>
                                <div className="font-medium">
                                  连接成功，发现 {testRes.tools.length} 个工具：
                                </div>
                                {testRes.tools.length > 0 && (
                                  <div className="mt-1 flex flex-wrap gap-1">
                                    {testRes.tools.slice(0, 12).map((t) => (
                                      <span
                                        key={t.name}
                                        title={t.description}
                                        className="rounded-md bg-white/85 px-1.5 py-0.5 font-mono text-[10.5px] text-ink"
                                      >
                                        {t.name}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div>连接失败：{testRes.error}</div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ── Notifications ── */}
          {tab === 'notifications' && (
            <div key="notifications" className="animate-panel-in space-y-6">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight text-ink">通知</h1>
                <p className="mt-1 text-[13px] text-zinc-500">
                  控制 Agent 完成接力、等待你拍板或真人被 @ 时的系统通知。
                </p>
              </div>
              <div className="divide-y divide-black/[0.05] rounded-[18px] bg-canvas ring-1 ring-black/[0.06]">
                <label className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3.5">
                  <div>
                    <div className="text-[13.5px] font-medium text-ink">轮次完成通知</div>
                    <div className="mt-0.5 text-[12px] text-zinc-500">
                      Agent 完成一轮接力后通过系统通知提醒你
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.notifyOnTurnComplete ?? true}
                    onChange={(e) =>
                      void persistPatch(
                        { notifyOnTurnComplete: e.target.checked },
                        '已更新通知设置'
                      )
                    }
                    className="h-4 w-4 accent-ink"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3.5">
                  <div>
                    <div className="text-[13.5px] font-medium text-ink">
                      等待拍板 / 权限请求通知
                    </div>
                    <div className="mt-0.5 text-[12px] text-zinc-500">
                      当需求卡在澄清卡片、Gate 放行或需要人工确认时弹窗提醒
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.notifyOnHumanWait ?? true}
                    onChange={(e) =>
                      void persistPatch({ notifyOnHumanWait: e.target.checked }, '已更新通知设置')
                    }
                    className="h-4 w-4 accent-ink"
                  />
                </label>
              </div>
            </div>
          )}

          {/* ── Agents & Roles ── */}
          {tab === 'agents' && (
            <div key="agents" className="animate-panel-in space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h1 className="text-[22px] font-semibold tracking-tight text-ink">
                    智能体与角色
                  </h1>
                  <p className="mt-1 text-[13px] text-zinc-500">
                    管理群聊中的内置智能体、自定义专家角色与真人成员。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenRolesModal}
                  className="btn-primary rounded-full px-4 py-2 text-[12.5px] font-medium"
                >
                  管理与新增角色
                </button>
              </div>

              <div className="space-y-2">
                {actors
                  .filter((a) => a.id !== 'actor_human_local')
                  .map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between rounded-[16px] bg-canvas px-4 py-3 ring-1 ring-black/[0.06]"
                    >
                      <div className="flex items-center gap-3">
                        <RoleAvatarBadge avatar={a.avatar} roleKey={a.roleKey} size="md" />
                        <div>
                          <div className="text-[13.5px] font-semibold text-ink">@{a.name}</div>
                          <div className="text-[11.5px] text-zinc-500">
                            {a.kind === 'agent'
                              ? `工具权限 ${a.allowedTools.length} 项 · ${a.runtimeType}`
                              : '真人成员'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onOpenRolesModal}
                        className="btn-soft rounded-full px-3 py-1 text-[11.5px] font-medium"
                      >
                        配置
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* ── Integrations & Sync ── */}
          {tab === 'integrations' && (
            <div key="integrations" className="animate-panel-in space-y-6">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight text-ink">飞书与协同</h1>
                <p className="mt-1 text-[13px] text-zinc-500">
                  配置飞书群机器人桥接与多端局域网协同服务。
                </p>
              </div>

              <div className="space-y-4 rounded-[18px] bg-canvas p-5 ring-1 ring-black/[0.06]">
                <label className="flex cursor-pointer items-center justify-between">
                  <div>
                    <div className="text-[13.5px] font-medium text-ink">启用飞书群双向同步</div>
                    <div className="text-[12px] text-zinc-500">
                      把需求澄清卡与 Gate 放行投影到飞书群，支持群内回复触发接力
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={feishuEnabled}
                    onChange={(e) => setFeishuEnabled(e.target.checked)}
                    className="h-4 w-4 accent-ink"
                  />
                </label>

                <div className="space-y-2.5 border-t border-black/[0.06] pt-4">
                  <div className="text-[12px] font-medium text-zinc-600">
                    方式一：飞书群自定义机器人 Webhook（最快接入，支持门控卡片与加签）
                  </div>
                  <input
                    value={feishuWebhookUrl}
                    onChange={(e) => setFeishuWebhookUrl(e.target.value)}
                    placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                    className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12px] text-ink outline-none"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="password"
                      value={feishuSignSecret}
                      onChange={(e) => setFeishuSignSecret(e.target.value)}
                      placeholder="签名校验密钥 Sign Secret（可选）"
                      className="input-field rounded-xl px-3 py-2 text-[12.5px] text-ink outline-none"
                    />
                    <input
                      type="password"
                      value={feishuVerificationToken}
                      onChange={(e) => setFeishuVerificationToken(e.target.value)}
                      placeholder="回调 Verification Token（可选）"
                      className="input-field rounded-xl px-3 py-2 text-[12.5px] text-ink outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-black/[0.06] pt-4">
                  <div className="flex items-center justify-between">
                    <div className="text-[12px] font-medium text-zinc-600">
                      方式二：飞书企业自建应用（支持免公网 IP WebSocket 长连接）
                    </div>
                    <select
                      value={feishuConnectionMode}
                      onChange={(e) =>
                        setFeishuConnectionMode(e.target.value as 'webhook' | 'websocket')
                      }
                      className="input-field rounded-lg px-2.5 py-1 text-[11.5px] text-ink outline-none"
                    >
                      <option value="websocket">WebSocket 长连接（免公网 IP 推荐）</option>
                      <option value="webhook">HTTP Webhook 回调</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      value={feishuAppId}
                      onChange={(e) => setFeishuAppId(e.target.value)}
                      placeholder="Feishu App ID"
                      className="input-field rounded-xl px-3 py-2 text-[12.5px] text-ink outline-none"
                    />
                    <input
                      type="password"
                      value={feishuAppSecret}
                      onChange={(e) => setFeishuAppSecret(e.target.value)}
                      placeholder="Feishu App Secret"
                      className="input-field rounded-xl px-3 py-2 text-[12.5px] text-ink outline-none"
                    />
                  </div>
                  <label className="flex cursor-pointer items-center justify-between rounded-xl bg-white/70 px-3 py-2 text-[12px] text-zinc-600 ring-1 ring-black/[0.04]">
                    <span>群聊非 Owner 成员安全熔断（群成员 @分身 仅允许只读查进度，禁止写代码/跑命令）</span>
                    <input
                      type="checkbox"
                      checked={feishuGroupOwnerToolsOnly}
                      onChange={(e) => setFeishuGroupOwnerToolsOnly(e.target.checked)}
                      className="h-4 w-4 accent-ink"
                    />
                  </label>
                </div>

                <div className="space-y-2 border-t border-black/[0.06] pt-4">
                  <label className="flex cursor-pointer items-center justify-between text-[12px] font-medium text-zinc-700">
                    <span>跨工具共享记忆中台（TencentDB-Agent-Memory Proxy 头注入）</span>
                    <input
                      type="checkbox"
                      checked={memoryProxyEnabled}
                      onChange={(e) => setMemoryProxyEnabled(e.target.checked)}
                      className="h-4 w-4 accent-ink"
                    />
                  </label>
                  {memoryProxyEnabled && (
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <input
                        type="password"
                        value={memoryProxyUserKey}
                        onChange={(e) => setMemoryProxyUserKey(e.target.value)}
                        placeholder="X-Memory-User-Key"
                        className="input-field rounded-xl px-3 py-2 text-[12.5px] text-ink outline-none"
                      />
                      <input
                        value={memoryProxyTeamId}
                        onChange={(e) => setMemoryProxyTeamId(e.target.value)}
                        placeholder="X-Memory-Team-Id（可选）"
                        className="input-field rounded-xl px-3 py-2 text-[12.5px] text-ink outline-none"
                      />
                    </div>
                  )}
                </div>

                <div className="border-t border-black/[0.06] pt-4">
                  <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                    多端协同 Sync Server URL（可选，中台飞书回调地址为 &lt;URL&gt;/api/webhooks/feishu）
                  </label>
                  <input
                    value={syncServerUrl}
                    onChange={(e) => setSyncServerUrl(e.target.value)}
                    placeholder="http://127.0.0.1:7878"
                    className="input-field w-full rounded-xl px-3 py-2 font-mono text-[12.5px] text-ink outline-none"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      void persistPatch(
                        {
                          feishuEnabled,
                          feishuWebhookUrl: feishuWebhookUrl.trim(),
                          feishuSignSecret: feishuSignSecret.trim(),
                          feishuVerificationToken: feishuVerificationToken.trim(),
                          feishuAppId: feishuAppId.trim(),
                          feishuAppSecret: feishuAppSecret.trim(),
                          feishuConnectionMode,
                          feishuGroupOwnerToolsOnly,
                          memoryProxy: {
                            enabled: memoryProxyEnabled,
                            userKey: memoryProxyUserKey.trim(),
                            teamId: memoryProxyTeamId.trim(),
                          },
                          syncServerUrl: syncServerUrl.trim(),
                        },
                        '已保存连接与协同配置'
                      )
                    }
                    className="btn-primary rounded-full px-5 py-1.5 text-[12.5px] font-medium"
                  >
                    保存配置
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── Workspace & Git ── */}
          {tab === 'workspace' && (
            <div key="workspace" className="animate-panel-in space-y-6">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight text-ink">
                  工作区与 Git
                </h1>
                <p className="mt-1 text-[13px] text-zinc-500">
                  Kite 为每个需求自动创建独立 Git Worktree 分支，不污染你的主工作树。
                </p>
              </div>
              <div className="space-y-3 rounded-[18px] bg-canvas p-5 text-[13px] ring-1 ring-black/[0.06]">
                <div className="flex justify-between">
                  <span className="text-zinc-500">当前仓库</span>
                  <span className="font-medium text-ink">{activeWorkspace?.name ?? '未选择'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="shrink-0 text-zinc-500">本地路径</span>
                  <span className="truncate font-mono text-[12px] text-zinc-700">
                    {activeWorkspace?.repoPath ?? '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">默认主干分支</span>
                  <span className="font-mono text-[12px] text-ink">
                    {activeWorkspace?.defaultBranch ?? 'main'}
                  </span>
                </div>
              </div>

              <div className="space-y-3 rounded-[18px] bg-canvas p-5 ring-1 ring-black/[0.06]">
                <div>
                  <h2 className="text-[15px] font-semibold text-ink">
                    一键初始化 <code className="font-mono text-[13px]">.kite/</code> 工程规范套件
                  </h2>
                  <p className="mt-1 text-[12.5px] text-zinc-500">
                    自动生成宿主测试门禁（<code>verify.json</code>）、确定性工程技能（<code>skills/</code>）与只读审查子智能体（<code>agents/</code>），默认不覆盖你已有的自定义配置。
                  </p>
                </div>

                <div className="space-y-2.5">
                  {starterTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="flex flex-wrap items-start justify-between gap-3 rounded-2xl bg-white p-4 ring-1 ring-black/[0.06]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[13.5px] font-semibold text-ink">{tpl.name}</span>
                          <span className="rounded-full bg-inset px-2 py-0.5 font-mono text-[10.5px] text-zinc-600">
                            {tpl.badge}
                          </span>
                        </div>
                        <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
                          {tpl.description}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {tpl.files.map((f) => (
                            <span
                              key={f}
                              className="rounded-md bg-canvas px-2 py-0.5 font-mono text-[10.5px] text-zinc-600"
                            >
                              {f}
                            </span>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!activeWorkspace?.id || applyingTemplateId === tpl.id}
                        onClick={async () => {
                          if (!activeWorkspace?.id) return;
                          setApplyingTemplateId(tpl.id);
                          try {
                            const res = await window.relayApi.applyStarterTemplate({
                              workspaceId: activeWorkspace.id,
                              templateId: tpl.id,
                            });
                            showToast(res.message);
                            const latestSkills = await window.relayApi.listWorkspaceSkills(
                              activeWorkspace.id
                            );
                            setSkills(latestSkills);
                          } finally {
                            setApplyingTemplateId(null);
                          }
                        }}
                        className="btn-primary shrink-0 rounded-full px-4 py-1.5 text-[12px] font-medium disabled:opacity-50"
                      >
                        {applyingTemplateId === tpl.id ? '写入中…' : '一键写入当前仓库'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

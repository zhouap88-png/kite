import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Hand,
  Settings2,
  Shield,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { AppSettings, PermissionMode } from '@relay-space/core/shared';

const MODEL_PRESETS: Array<{ id: string; label: string; hint: string }> = [
  { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', hint: '均衡主力 · 推荐' },
  { id: 'claude-opus-4-20250514', label: 'Claude Opus 4', hint: '复杂架构与深度推理' },
  { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku', hint: '极速轻量' },
  { id: 'gpt-4o', label: 'GPT-4o', hint: 'OpenAI 通用' },
  { id: 'o3-mini', label: 'o3-mini', hint: 'OpenAI 推理' },
  { id: 'deepseek-chat', label: 'DeepSeek V3', hint: '高性价比' },
  { id: 'deepseek-reasoner', label: 'DeepSeek R1', hint: '深度思考' },
];

const PERMISSION_OPTIONS: Array<{
  mode: PermissionMode;
  title: string;
  description: string;
  icon: typeof Hand;
  dangerTone?: boolean;
}> = [
  {
    mode: 'ask_every_time',
    title: '每次询问',
    description: '执行命令、修改 Workspace 文件或高风险操作前，始终询问',
    icon: Hand,
  },
  {
    mode: 'auto_approve',
    title: '自动审批',
    description: '仅在检测到潜在风险时询问',
    icon: Shield,
  },
  {
    mode: 'full_access',
    title: '完全访问',
    description: '不再询问，可自由访问你的文件、终端和网络',
    icon: ShieldAlert,
    dangerTone: true,
  },
];

function shortModelLabel(settings: AppSettings | null): string {
  if (!settings) return '选择模型';
  if (settings.provider === 'demo') return 'Demo 模式';
  const activeProfile = settings.activeModelProfileId
    ? (settings.modelProfiles ?? []).find((p) => p.id === settings.activeModelProfileId)
    : undefined;
  if (activeProfile?.name) {
    return activeProfile.name.length > 22
      ? `${activeProfile.name.slice(0, 22)}…`
      : activeProfile.name;
  }
  const raw = settings.defaultModel || 'claude-sonnet-4';
  const preset = MODEL_PRESETS.find((m) => m.id === raw);
  if (preset) return preset.label;
  return raw.length > 22 ? `${raw.slice(0, 22)}…` : raw;
}

interface ComposerControlsProps {
  settings: AppSettings | null;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onOpenFullSettings: () => void;
}

export const ComposerControls: React.FC<ComposerControlsProps> = ({
  settings,
  onUpdateSettings,
  onOpenFullSettings,
}) => {
  const [openMenu, setOpenMenu] = useState<'model' | 'permission' | null>(null);
  const [customModel, setCustomModel] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const currentMode: PermissionMode = settings?.permissionMode ?? 'auto_approve';
  const activePerm =
    PERMISSION_OPTIONS.find((o) => o.mode === currentMode) ?? PERMISSION_OPTIONS[1];
  const ActivePermIcon = activePerm.icon;

  const selectModel = async (modelId: string) => {
    const trimmed = modelId.trim();
    if (!trimmed) return;
    await onUpdateSettings({ defaultModel: trimmed });
    setCustomModel('');
    setOpenMenu(null);
  };

  const selectPermission = async (mode: PermissionMode) => {
    await onUpdateSettings({ permissionMode: mode });
    setOpenMenu(null);
  };

  return (
    <div ref={containerRef} className="relative flex items-center gap-1.5">
      {/* Model Selector Trigger */}
      <button
        type="button"
        onClick={() => setOpenMenu((m) => (m === 'model' ? null : 'model'))}
        title="切换当前执行模型"
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-all duration-150 active:scale-[0.97] ${
          openMenu === 'model'
            ? 'bg-white text-ink shadow-[0_1px_4px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.1]'
            : 'bg-white/80 text-zinc-600 ring-1 ring-inset ring-black/[0.06] hover:bg-white hover:text-ink'
        }`}
      >
        <Sparkles className="h-3.5 w-3.5 text-zinc-500" strokeWidth={1.6} />
        <span className="max-w-[140px] truncate">{shortModelLabel(settings)}</span>
        <ChevronDown
          className={`h-3 w-3 text-zinc-400 transition-transform duration-200 ${
            openMenu === 'model' ? 'rotate-180' : ''
          }`}
          strokeWidth={1.75}
        />
      </button>

      {/* Permission Mode Selector Trigger */}
      <button
        type="button"
        onClick={() => setOpenMenu((m) => (m === 'permission' ? null : 'permission'))}
        title="切换 Agent 执行权限策略"
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-all duration-150 active:scale-[0.97] ${
          currentMode === 'full_access'
            ? 'bg-[#f6ede8] text-[#9a411f] ring-1 ring-inset ring-[#c46a45]/25 hover:bg-[#f2e4dc]'
            : openMenu === 'permission'
              ? 'bg-white text-ink shadow-[0_1px_4px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.1]'
              : 'bg-white/80 text-zinc-600 ring-1 ring-inset ring-black/[0.06] hover:bg-white hover:text-ink'
        }`}
      >
        <ActivePermIcon className="h-3.5 w-3.5" strokeWidth={1.6} />
        <span>{activePerm.title}</span>
        <ChevronDown
          className={`h-3 w-3 opacity-60 transition-transform duration-200 ${
            openMenu === 'permission' ? 'rotate-180' : ''
          }`}
          strokeWidth={1.75}
        />
      </button>

      {/* Upward Model Selector Popover */}
      {openMenu === 'model' && (
        <div className="glass-pop absolute bottom-full left-0 z-40 mb-2 w-[292px] animate-pop-in rounded-[18px] p-1.5">
          {(settings?.modelProfiles?.length ?? 0) > 0 && (
            <>
              <div className="px-2.5 pb-1 pt-1 text-[10.5px] font-semibold tracking-wide text-zinc-400">
                我的已配置模型
              </div>
              <div className="mb-1.5 max-h-48 space-y-0.5 overflow-y-auto">
                {(settings?.modelProfiles ?? []).map((p) => {
                  const selected = settings?.activeModelProfileId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={async () => {
                        await onUpdateSettings({
                          activeModelProfileId: p.id,
                          provider: p.provider,
                          defaultModel: p.modelId,
                          apiKey: p.apiKey,
                          baseUrl: p.baseUrl,
                        });
                        setOpenMenu(null);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                        selected
                          ? 'bg-black/[0.06] text-ink'
                          : 'text-zinc-700 hover:bg-black/[0.035]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[12.5px] font-semibold text-ink">{p.name}</div>
                        <div className="truncate font-mono text-[10.5px] text-zinc-400">
                          {p.modelId}
                        </div>
                      </div>
                      {selected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-ink" strokeWidth={2} />
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="my-1 border-t border-black/[0.06]" />
            </>
          )}

          <div className="px-2.5 pb-1 pt-1 text-[10.5px] font-semibold tracking-wide text-zinc-400">
            快速切换 Model ID ({settings?.provider ?? 'demo'})
          </div>
          <div className="max-h-44 space-y-0.5 overflow-y-auto">
            {MODEL_PRESETS.map((m) => {
              const selected =
                !settings?.activeModelProfileId && settings?.defaultModel === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => void selectModel(m.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                    selected ? 'bg-black/[0.05] text-ink' : 'text-zinc-700 hover:bg-black/[0.035]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-ink">{m.label}</div>
                    <div className="truncate text-[10px] text-zinc-400">{m.hint}</div>
                  </div>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-ink" strokeWidth={2} />}
                </button>
              );
            })}
          </div>

          <div className="mt-1.5 border-t border-black/[0.06] pt-1.5">
            <div className="flex items-center gap-1 px-1">
              <input
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void selectModel(customModel);
                  }
                }}
                placeholder="输入自定义 Model ID 回车..."
                className="input-field min-w-0 flex-1 rounded-lg px-2 py-1 font-mono text-[11px] text-ink outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onOpenFullSettings();
              }}
              className="mt-1 flex w-full items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-500 transition hover:bg-black/[0.04] hover:text-ink"
            >
              <Settings2 className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>管理多模型与 API Key…</span>
            </button>
          </div>
        </div>
      )}

      {/* Upward Permission Mode Popover (faithful to macOS 3-tier access selector) */}
      {openMenu === 'permission' && (
        <div className="glass-pop absolute bottom-full left-0 z-40 mb-2 w-[348px] animate-pop-in rounded-[20px] p-2">
          <div className="space-y-1">
            {PERMISSION_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = currentMode === opt.mode;
              const isDangerSelected = selected && opt.dangerTone;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => void selectPermission(opt.mode)}
                  className={`flex w-full items-start justify-between gap-3 rounded-[14px] px-3 py-2.5 text-left transition-all duration-150 ${
                    isDangerSelected
                      ? 'bg-[#efebe7] text-[#9a411f]'
                      : selected
                        ? 'bg-black/[0.05] text-ink'
                        : 'text-zinc-800 hover:bg-black/[0.035]'
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Icon
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        isDangerSelected
                          ? 'text-[#9a411f]'
                          : opt.dangerTone
                            ? 'text-[#9a411f]/75'
                            : 'text-zinc-500'
                      }`}
                      strokeWidth={1.65}
                    />
                    <div className="min-w-0">
                      <div
                        className={`text-[13px] font-semibold leading-snug ${
                          isDangerSelected ? 'text-[#9a411f]' : 'text-ink'
                        }`}
                      >
                        {opt.title}
                      </div>
                      <div
                        className={`mt-0.5 text-[11.5px] leading-relaxed ${
                          isDangerSelected ? 'text-[#9a411f]/85' : 'text-zinc-500'
                        }`}
                      >
                        {opt.description}
                      </div>
                    </div>
                  </div>
                  {selected && (
                    <Check
                      className={`mt-1 h-4 w-4 shrink-0 ${
                        isDangerSelected ? 'text-[#9a411f]' : 'text-ink'
                      }`}
                      strokeWidth={2}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

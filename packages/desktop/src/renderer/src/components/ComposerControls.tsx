import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isImeComposingEvent } from '../utils/ime';
import { hasRoleEngine, RoleRuntimeNotice, usesDemoDefault } from './RoleRuntimeNotice';
import {
  Check,
  ChevronDown,
  Code2,
  Compass,
  FileLock2,
  Hand,
  Layers,
  Plus,
  Settings2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  WORK_MODE_OPTIONS,
  type Actor,
  type AppSettings,
  type ModelProfile,
  type PermissionMode,
  type RoleKey,
} from '@relay-space/core/shared';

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

function resolveConfiguredProfiles(settings: AppSettings | null): ModelProfile[] {
  if (!settings) return [];
  if (settings.modelProfiles && settings.modelProfiles.length > 0) {
    return settings.modelProfiles;
  }
  if (settings.provider !== 'demo' && (settings.defaultModel || settings.apiKey)) {
    return [
      {
        id: 'mp_default_migrated',
        name: settings.defaultModel || '当前模型',
        provider: settings.provider,
        modelId: settings.defaultModel,
        apiKey: settings.apiKey,
        baseUrl: settings.baseUrl,
      },
    ];
  }
  return [];
}

function currentModelLabel(settings: AppSettings | null, profiles: ModelProfile[], actors: Actor[]): string {
  if (!settings) return '选择模型';
  if (usesDemoDefault(settings)) return hasRoleEngine(actors) ? '内置 Demo' : 'Demo 模式';
  const activeProfile = settings.activeModelProfileId
    ? profiles.find((p) => p.id === settings.activeModelProfileId)
    : profiles.find(
        (p) => p.provider === settings.provider && p.modelId === settings.defaultModel
      );
  return activeProfile?.name || settings.defaultModel || '未配置模型';
}

const WORK_MODE_ICONS: Record<RoleKey, typeof Code2> = {
  dev: Code2,
  arch: Layers,
  clarifier: Compass,
  reviewer: ShieldCheck,
};

interface ComposerControlsProps {
  settings: AppSettings | null;
  actors?: Actor[];
  onOpenRoles?: () => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onOpenFullSettings: () => void;
  workMode?: RoleKey;
  onSelectWorkMode?: (mode: RoleKey) => void;
  planModeActive?: boolean;
  onTogglePlanMode?: (next: boolean) => Promise<void>;
  onMenuOpen?: () => void;
}

export const ComposerControls: React.FC<ComposerControlsProps> = ({
  settings,
  actors = [],
  onOpenRoles,
  onUpdateSettings,
  onOpenFullSettings,
  workMode,
  onSelectWorkMode,
  planModeActive = false,
  onTogglePlanMode,
  onMenuOpen,
}) => {
  const [openMenu, setOpenMenu] = useState<'model' | 'mode' | 'permission' | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const profiles = useMemo(() => resolveConfiguredProfiles(settings), [settings]);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImeComposingEvent(e)) {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openMenu]);

  const toggleMenu = (target: 'model' | 'mode' | 'permission') => {
    setOpenMenu((prev) => {
      const next = prev === target ? null : target;
      if (next) onMenuOpen?.();
      return next;
    });
  };

  const isStrictOrg = settings?.orgSecurityPosture === 'strict';
  const currentMode: PermissionMode = isStrictOrg
    ? 'ask_every_time'
    : (settings?.permissionMode ?? 'auto_approve');
  const activePerm =
    PERMISSION_OPTIONS.find((o) => o.mode === currentMode) ?? PERMISSION_OPTIONS[1];
  const ActivePermIcon = activePerm.icon;

  const modelLabel = currentModelLabel(settings, profiles, actors);

  const selectProfile = async (p: ModelProfile) => {
    await onUpdateSettings({
      modelProfiles: profiles,
      activeModelProfileId: p.id,
      provider: p.provider,
      defaultModel: p.modelId,
      apiKey: p.apiKey,
      baseUrl: p.baseUrl,
    });
    setOpenMenu(null);
  };

  const selectPermission = async (mode: PermissionMode) => {
    await onUpdateSettings({ permissionMode: mode });
    setOpenMenu(null);
  };

  return (
    <div ref={containerRef} className="@container/controls relative flex w-full min-w-0 flex-col gap-1.5">
      <RoleRuntimeNotice actors={actors} onOpenRoles={onOpenRoles} />
      <div
        role="group"
        aria-label="对话设置"
        className="flex max-w-full flex-wrap items-center gap-1.5 @min-[208px]/controls:grid @min-[208px]/controls:grid-cols-2 @min-[354px]/controls:flex @min-[354px]/controls:flex-nowrap @max-[430px]/controls:[&>button]:gap-1 @max-[430px]/controls:[&>button]:px-1.5"
      >
        <button
          type="button"
          onClick={() => toggleMenu('model')}
          title="切换内置默认模型，保留角色单独绑定的引擎"
          className={`inline-flex min-w-0 max-w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 text-[11.5px] font-medium transition-all duration-150 active:scale-[0.97] ${
            openMenu === 'model'
              ? 'bg-white text-ink shadow-[0_1px_4px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.1]'
              : 'bg-white/80 text-zinc-600 ring-1 ring-inset ring-black/[0.06] hover:bg-white hover:text-ink'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-zinc-500" strokeWidth={1.6} />
          <span className="max-w-[160px] truncate" title={modelLabel}>{modelLabel}</span>
          <ChevronDown
            className={`h-3 w-3 shrink-0 text-zinc-400 transition-transform duration-200 ${
              openMenu === 'model' ? 'rotate-180' : ''
            }`}
            strokeWidth={1.75}
          />
        </button>

        {workMode && onSelectWorkMode && (
          <button
            type="button"
            data-testid="work-mode-trigger"
            onClick={() => toggleMenu('mode')}
            title="切换当前 AI 工作模式（也可在输入框敲 /编码 /方案 /澄清 /评审）"
            className={`inline-flex max-w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 text-[11.5px] font-medium transition-all duration-150 active:scale-[0.97] ${
              openMenu === 'mode'
                ? 'bg-white text-ink shadow-[0_1px_4px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.1]'
                : 'bg-white/80 text-zinc-700 ring-1 ring-inset ring-black/[0.06] hover:bg-white hover:text-ink'
            }`}
          >
            {(() => {
              const ModeIcon = WORK_MODE_ICONS[workMode] ?? Code2;
              const label =
                WORK_MODE_OPTIONS.find((m) => m.mode === workMode)?.label ?? '编码直出';
              return (
                <>
                  <ModeIcon className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.65} />
                  <span>{label}</span>
                </>
              );
            })()}
            <ChevronDown
              className={`h-3 w-3 text-zinc-400 transition-transform duration-200 ${
                openMenu === 'mode' ? 'rotate-180' : ''
              }`}
              strokeWidth={1.75}
            />
          </button>
        )}

        <button
          type="button"
          onClick={() => toggleMenu('permission')}
          title="切换 Agent 执行权限策略"
          className={`inline-flex max-w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 text-[11.5px] font-medium transition-all duration-150 active:scale-[0.97] ${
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

        {onTogglePlanMode && (
          <button
            type="button"
            onClick={() => void onTogglePlanMode(!planModeActive)}
            title={
              planModeActive
                ? 'Plan-First 只读规划已开启：Agent 必须先提交执行计划获批后才能修改文件（点击关闭）'
                : '开启 Plan-First 只读规划锁：先只读探索并提交计划，审批通过后再允许写文件'
            }
            className={`inline-flex max-w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 text-[11.5px] font-medium transition-all duration-150 active:scale-[0.97] ${
              planModeActive
                ? 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-300/70 hover:bg-indigo-100/80'
                : 'bg-white/80 text-zinc-600 ring-1 ring-inset ring-black/[0.06] hover:bg-white hover:text-ink'
            }`}
          >
            <FileLock2 className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span>{planModeActive ? '规划只读' : '规划锁'}</span>
          </button>
        )}
      </div>

      {/* Upward Model Selector Popover — ONLY user-configured models */}
      {openMenu === 'model' && (
        <div className="glass-pop absolute bottom-full left-0 z-40 mb-2 w-[284px] animate-pop-in rounded-[18px] p-1.5">
          <div className="flex items-center justify-between px-2.5 pb-1 pt-1">
            <span className="text-[10.5px] font-semibold tracking-wide text-zinc-400">
              内置默认模型
            </span>
            <span className="font-mono text-[10px] text-zinc-400">{profiles.length}</span>
          </div>

          {profiles.length > 0 ? (
            <div className="max-h-60 space-y-0.5 overflow-y-auto">
              {profiles.map((p) => {
                const selected =
                  settings && !usesDemoDefault(settings) &&
                  (settings?.activeModelProfileId === p.id ||
                    (!settings?.activeModelProfileId &&
                      settings?.provider === p.provider &&
                      settings?.defaultModel === p.modelId));
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void selectProfile(p)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      selected ? 'bg-black/[0.06] text-ink' : 'text-zinc-700 hover:bg-black/[0.035]'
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
          ) : (
            <div className="px-3 py-4 text-center text-[12px] text-zinc-400">
              暂未配置模型，点击下方添加你自己的模型
            </div>
          )}

          <div className="mt-1.5 border-t border-black/[0.06] pt-1.5">
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onOpenFullSettings();
              }}
              className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12px] font-medium text-zinc-600 transition hover:bg-black/[0.04] hover:text-ink"
            >
              <span className="inline-flex items-center gap-1.5">
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>添加 / 管理我的模型</span>
              </span>
              <Settings2 className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.6} />
            </button>
          </div>
        </div>
      )}

      {/* Upward Work Mode Popover */}
      {openMenu === 'mode' && workMode && onSelectWorkMode && (
        <div className="glass-pop absolute bottom-full left-0 z-40 mb-2 w-[300px] animate-pop-in rounded-[20px] p-1.5">
          <div className="px-2.5 pb-1 pt-1 text-[10.5px] font-semibold tracking-wide text-zinc-400">
            AI 工作模式（无需手敲 @角色）
          </div>
          <div className="space-y-0.5">
            {WORK_MODE_OPTIONS.map((opt) => {
              const Icon = WORK_MODE_ICONS[opt.mode];
              const selected = workMode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  data-testid={`work-mode-option-${opt.mode}`}
                  onClick={() => {
                    onSelectWorkMode(opt.mode);
                    setOpenMenu(null);
                  }}
                  className={`flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                    selected ? 'bg-black/[0.06] text-ink' : 'text-zinc-700 hover:bg-black/[0.035]'
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={1.7} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                        <span>{opt.label}</span>
                        <span className="font-mono text-[10px] font-normal text-zinc-400">
                          {opt.slash}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] leading-snug text-zinc-500">
                        {opt.subtitle}
                      </div>
                    </div>
                  </div>
                  {selected && (
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink" strokeWidth={2} />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Upward Permission Mode Popover */}
      {openMenu === 'permission' && (
        <div className="glass-pop absolute bottom-full left-0 z-40 mb-2 w-[348px] animate-pop-in rounded-[20px] p-2">
          {isStrictOrg && (
            <div className="mb-1.5 rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800">
              当前组织已开启严格安全基线（Strict），已锁定为「每次询问」。
            </div>
          )}
          <div className="space-y-1">
            {PERMISSION_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = currentMode === opt.mode;
              const lockedByOrg = isStrictOrg && opt.mode !== 'ask_every_time';
              const isDangerSelected = selected && opt.dangerTone;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  disabled={lockedByOrg}
                  onClick={() => !lockedByOrg && void selectPermission(opt.mode)}
                  className={`flex w-full items-start justify-between gap-3 rounded-[14px] px-3 py-2.5 text-left transition-all duration-150 ${
                    lockedByOrg
                      ? 'cursor-not-allowed opacity-45'
                      : isDangerSelected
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

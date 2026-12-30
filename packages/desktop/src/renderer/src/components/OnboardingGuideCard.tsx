import React, { useState } from 'react';
import { desktop } from '../utils/platform';
import { hasRoleEngine, usesDemoDefault } from './RoleRuntimeNotice';
import {
  Building2,
  CheckCircle2,
  Cpu,
  FolderGit2,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import type { Actor, AppSettings, RuntimeType, Workspace } from '@relay-space/core/shared';

export interface DetectedRuntimeOption {
  type: RuntimeType;
  label: string;
  available: boolean;
  binaryPath?: string;
}

export function isDemoModeUnconfigured(
  settings: AppSettings | null | undefined,
  actors: Actor[],
  hubConnected: boolean
): boolean {
  if (hubConnected) return false;
  if (!settings) return false;
  if (!usesDemoDefault(settings)) return false;
  if (
    (settings.modelProfiles ?? []).some(
      (p) => p.provider !== 'demo' && Boolean(p.apiKey?.trim())
    )
  ) {
    return false;
  }
  return !hasRoleEngine(actors);
}

interface OnboardingGuideCardProps {
  activeWorkspace: Workspace | null;
  detectedRuntimes: DetectedRuntimeOption[];
  onPickWorkspace: () => Promise<void> | void;
  onBindCliToDev: (runtimeType: Exclude<RuntimeType, 'native'>) => Promise<void>;
  onOpenModelSettings: () => void;
  onOpenHubModal: () => void;
  onOpenWorkspaceSettings: () => void;
  onDismiss?: () => void;
}

export const OnboardingGuideCard: React.FC<OnboardingGuideCardProps> = ({
  activeWorkspace,
  detectedRuntimes,
  onPickWorkspace,
  onBindCliToDev,
  onOpenModelSettings,
  onOpenHubModal,
  onOpenWorkspaceSettings,
  onDismiss,
}) => {
  const [bindingCli, setBindingCli] = useState<string | null>(null);
  const availableClis = detectedRuntimes.filter(
    (r): r is DetectedRuntimeOption & { type: Exclude<RuntimeType, 'native'> } =>
      r.type !== 'native' && r.available
  );

  return (
    <div className="mb-4 rounded-[22px] bg-white p-5 text-left shadow-card ring-1 ring-black/[0.07]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-500/20">
            <Sparkles className="h-3 w-3" />
            <span>当前为内置演示模式（零 Key 体验）</span>
          </div>
          <h3 className="mt-2 text-[15px] font-semibold tracking-tight text-ink">
            选择仓库和编码工具，开始第一个任务
          </h3>
          <p className="mt-0.5 text-[12px] text-zinc-500">
            {desktop.projectCommandNotice}外部工具按各自权限运行。
          </p>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            title="收起引导"
            className="rounded-full p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="mt-4 grid gap-2.5">
        {/* Step 1: Workspace */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-canvas px-3.5 py-2.5 ring-1 ring-black/[0.04]">
          <div className="flex items-center gap-2.5">
            {activeWorkspace ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <FolderGit2 className="h-4 w-4 shrink-0 text-zinc-500" />
            )}
            <div className="text-[12.5px]">
              <span className="font-semibold text-ink">① 本地代码仓库：</span>
              {activeWorkspace ? (
                <span className="text-zinc-600">
                  已绑定 <strong className="font-medium text-ink">{activeWorkspace.name}</strong>
                </span>
              ) : (
                <span className="text-zinc-500">尚未选择本地 Git 仓库目录</span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onPickWorkspace()}
            className="btn-soft rounded-full px-3 py-1 text-[11.5px] font-medium"
          >
            {activeWorkspace ? '切换仓库' : '选择本地仓库'}
          </button>
        </div>

        {/* Step 2: Connect CLI or API Key or Hub */}
        <div className="rounded-2xl bg-canvas px-3.5 py-3 ring-1 ring-black/[0.04]">
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
            <Cpu className="h-4 w-4 shrink-0 text-zinc-500" />
            <span>② 选择一种真实执行引擎（三选一即可）：</span>
          </div>
          {availableClis.length > 0 && (
            <p className="mt-1.5 text-[12px] leading-5 text-zinc-600">
              启用 CLI 后，所有任务的「研发」角色都会使用它，可能发送项目内容并消耗额度。
            </p>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {availableClis.map((cli) => (
              <button
                key={cli.type}
                type="button"
                data-testid={`bind-cli-${cli.type}`}
                disabled={bindingCli === cli.type}
                onClick={async () => {
                  setBindingCli(cli.type);
                  try {
                    await onBindCliToDev(cli.type);
                  } finally {
                    setBindingCli(null);
                  }
                }}
                className="btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11.5px] font-medium"
              >
                <Terminal className="h-3 w-3" />
                <span>
                  {bindingCli === cli.type ? '绑定中…' : `一键启用已装 ${cli.label}`}
                </span>
              </button>
            ))}

            <button
              type="button"
              data-testid="open-model-settings"
              onClick={onOpenModelSettings}
              className="btn-soft inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[11.5px] font-medium"
            >
              <Cpu className="h-3 w-3" />
              <span>配置自定义模型 API Key</span>
            </button>

            <button
              type="button"
              data-testid="open-hub-modal"
              onClick={onOpenHubModal}
              className="btn-soft inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[11.5px] font-medium"
            >
              <Building2 className="h-3 w-3" />
              <span>加入企业协同中台</span>
            </button>
          </div>
        </div>

        {/* Step 3: Optional .kite/ Starter Templates */}
        {activeWorkspace && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-canvas px-3.5 py-2.5 ring-1 ring-black/[0.04]">
            <div className="text-[12px] text-zinc-600">
              <strong className="font-semibold text-ink">③ 可选加固：</strong>
              一键写入 <code className="font-mono text-[11px]">.kite/verify.json</code> 宿主验收门禁与 TDD 规范技能
            </div>
            <button
              type="button"
              onClick={onOpenWorkspaceSettings}
              className="btn-soft rounded-full px-3 py-1 text-[11.5px] font-medium"
            >
              初始化工程模板
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

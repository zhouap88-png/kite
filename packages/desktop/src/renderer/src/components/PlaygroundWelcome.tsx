import { desktop } from '../utils/platform';
import React, { useState } from 'react';
import { ArrowRight, CircleCheck, CircleX, FileText, FolderOpen, RotateCcw } from 'lucide-react';

/** Offline replay of the pnpm run demo fixture. It has no access to the user's checkout. */
export function PlaygroundWelcome({ onChooseRepository }: { onChooseRepository: () => void }) {
  const [fixed, setFixed] = useState(false);
  const StatusIcon = fixed ? CircleCheck : CircleX;
  const ActionIcon = fixed ? RotateCcw : ArrowRight;

  return (
    <section className="grid min-w-0 items-center gap-4 rounded-[24px] border border-black/[0.06] bg-white p-4 shadow-sm min-[920px]:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-6 lg:p-6 xl:gap-8 xl:p-10">
      <div className="min-w-0">
        <h2 className="text-[20px] lg:text-[22px] xl:text-[25px] font-semibold tracking-tight text-ink">交给评审前，先跑一次测试</h2>
        <p className="mt-3 max-w-lg text-[14px] leading-6 text-zinc-600">
          选择你信任的仓库，把检查命令写进 <code className="whitespace-nowrap text-[13px] text-ink">.kite/verify.json</code>。
          交接时，Kite 会{desktop.checkLocation}依次运行命令。任何一项失败，任务就留在开发阶段。
        </p>
        <button type="button" onClick={onChooseRepository}
          className="btn-primary mt-5 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[13px] font-medium">
          <FolderOpen aria-hidden="true" className="h-4 w-4" />
          选择 Git 仓库
        </button>
        <p className="mt-3 text-[12px] text-zinc-500">还没配置检查也能交接，卡片会标明「未验证」。</p>
      </div>

      <div role="region" aria-label="交接示例回放" className="min-w-0 rounded-[20px] bg-gradient-to-br from-blue-50 to-[#d6e9ff] p-4 lg:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-1 px-1 text-[12px]">
          <span className="font-semibold text-blue-900">交接示例回放</span>
          <span className="text-blue-900/80">不执行命令 · 不调用模型</span>
        </div>
        <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-blue-900/5">
          <div className="flex items-center gap-2 px-5 py-3 text-[12px] text-zinc-600">
            <FileText aria-hidden="true" className="h-3.5 w-3.5" />
            <span className="font-mono">val.txt</span>
            <span className="ml-auto">期望值 42</span>
          </div>
          <div aria-live="polite" aria-atomic="true">
            <div className={`flex gap-4 px-5 py-2.5 font-mono text-sm ${fixed ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
              <span aria-hidden="true" className="text-zinc-500">1</span>
              <span><span className="sr-only">当前值</span>{fixed ? '42' : '0'}</span>
            </div>
            <div className="flex items-center gap-2 border-b border-zinc-100 px-5 py-4 font-mono text-[13px]">
              <span aria-hidden="true" className="text-zinc-500">$</span>
              <code>node check.mjs</code>
              <span className={`ml-auto font-medium ${fixed ? 'text-emerald-700' : 'text-rose-700'}`}>{fixed ? 'exit 0' : 'exit 1'}</span>
            </div>
            <div className="flex items-center justify-between gap-2 px-5 py-4">
              <span className="flex items-center gap-2 text-[14px] font-semibold text-ink">
                <StatusIcon aria-hidden="true" className={`h-5 w-5 ${fixed ? 'text-emerald-600' : 'text-rose-600'}`} />
                {fixed ? '交给评审' : '暂停交接'}
              </span>
              <button type="button" onClick={() => setFixed((value) => !value)}
                className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3.5 py-2 text-xs font-medium text-blue-800 hover:bg-blue-100">
                {fixed ? '再看一次' : '查看修复后'}
                <ActionIcon aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

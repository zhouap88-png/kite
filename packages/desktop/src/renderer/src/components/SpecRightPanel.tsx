import React, { useEffect, useState } from 'react';
import { desktop } from '../utils/platform';
import { useWorktreeChanges } from './useWorktreeChanges';
import { isImeComposingEvent } from '../utils/ime';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  GitMerge,
  GitPullRequest,
  History,
  ListChecks,
  Lock,
  Maximize2,
  MessageSquarePlus,
  Paperclip,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  deriveBranchState,
  formatBranchState,
  nextAcId,
  SUBTASK_STATUS_LABELS,
  type AcItem,
  type Actor,
  type AgentRun,
  type BackgroundSessionInfo,
  type BranchReport,
  type BranchState,
  type EvidenceKind,
  type ExternalAppId,
  type ExternalAppOption,
  type GitCheckpoint,
  type ManualVerificationResult,
  type MergePreflightResult,
  type Requirement,
  type RequirementSpec,
  type Subtask,
  type VerificationEvidence,
  type WorkflowLogEntry,
} from '@relay-space/core/shared';
import { RoleAvatarBadge, SFBranchIcon, SFDocIcon } from './SFIcons';
import { SegmentedControl } from './ui';
import { MarkdownView, type OpenFileCallback } from './MarkdownView';
import { StructuredDiffViewer } from './StructuredDiffViewer';

interface ManualCheckReceipt {
  requirementId: string;
  worktreePath: Requirement['worktreePath'];
  finishedAt: string;
  message: string;
  runs: Pick<ManualVerificationResult['runs'][number], 'command' | 'exitCode' | 'durationMs'>[];
}

interface SpecRightPanelProps {
  requirement: Requirement;
  specs: RequirementSpec[];
  runs: AgentRun[];
  subtasks: Subtask[];
  logs: WorkflowLogEntry[];
  evidences: VerificationEvidence[];
  checkpoints: GitCheckpoint[];
  /** Hub mode: what the baton holder's machine last reported about the requirement branch. */
  branchReport?: BranchReport | null;
  myActorId?: string | null;
  actorsById: Map<string, Actor>;
  onSaveSpec: (input: {
    contentMd: string;
    acChecklist: AcItem[];
    changeSummary?: string;
  }) => Promise<void>;
  onAttachEvidence: (input: {
    acId: string;
    kind: EvidenceKind;
    title: string;
    content: string;
  }) => Promise<void>;
  onEnsureWorktree: () => Promise<void>;
  onRollbackWorktree: () => Promise<{ ok: boolean; message: string }>;
  onDiscardFile?: (filePath: string) => Promise<{ ok: boolean; message: string }>;
  onQuoteDiffRef?: (ref: string) => void;
  onRestoreCheckpoint: (checkpointId: string) => Promise<{ ok: boolean; message: string }>;
  onCreatePr: () => Promise<{ ok: boolean; prUrl?: string; message: string }>;
  onMergeToMain?: () => Promise<{ ok: boolean; message: string }>;
  onSyncPrComments: () => Promise<{ ok: boolean; syncedCount: number; message: string }>;
  onRunVerificationGate?: () => Promise<ManualVerificationResult>;
  onExportSpec: () => Promise<{ saved: boolean; filePath?: string }>;
  onExportReport: () => Promise<{ saved: boolean; filePath?: string }>;
  onFetchDiff: () => Promise<string>;
  availableApps?: ExternalAppOption[];
  onOpenInApp?: (appId: ExternalAppId) => Promise<{ ok: boolean; message: string }>;
  onCheckMerge?: () => Promise<MergePreflightResult>;
  bgSessions?: BackgroundSessionInfo[];
  defaultDevCommand?: string;
  onStartBgSession?: (command?: string) => Promise<void>;
  onStopBgSession?: (sessionId: string) => Promise<void>;
  onReadBgSession?: (sessionId: string) => Promise<{ output?: string }>;
  onOpenPreviewUrl?: (url: string) => Promise<void>;
  /** Hub mode: the code lives on the baton holder's machine, so local git actions do not apply here. */
  codeIsRemote?: boolean;
  externalTab?: 'overview' | 'spec' | 'tasks' | 'diff' | null;
  onExternalTabHandled?: () => void;
  onOpenFile?: OpenFileCallback;
}

const SUBTASK_STATUS_CLS: Record<Subtask['status'], string> = {
  done: 'bg-success-soft text-success',
  rework: 'bg-danger-soft text-danger',
  waiting_human: 'bg-warning-soft text-warning',
  todo: 'bg-inset text-zinc-600',
  in_progress: 'bg-accent-soft text-accent-deep',
  in_review: 'bg-info-soft text-info',
};

const BRANCH_STEPS: Array<{ state: BranchState; label: string }> = [
  { state: 'no_branch', label: '未建分支' },
  { state: 'local_dev', label: '本机开发中' },
  { state: 'pushed', label: '已推送' },
  { state: 'mr_open', label: 'MR 已开' },
  { state: 'merged', label: '已合并' },
];

const shortSha = (sha: string | null) => (sha ? sha.slice(0, 8) : '—');

export const BranchStatusBoard: React.FC<{
  requirement: Requirement;
  report: BranchReport | null;
  myActorId: string | null;
}> = ({ requirement, report, myActorId }) => {
  const state = deriveBranchState(requirement, report);
  const stepIdx = BRANCH_STEPS.findIndex((s) => s.state === state);
  const isMine = Boolean(report && myActorId && report.ownerActorId === myActorId);
  const where = report ? (isMine ? `你本机（${report.host}）` : `${report.ownerName} 本机（${report.host}）`) : '持棒人本机';
  const branchName = report?.branchName ?? requirement.branchName;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1">
        {BRANCH_STEPS.map((step, i) => (
          <div
            key={step.state}
            className={`flex-1 rounded-full px-1 py-0.5 text-center text-[10px] font-medium ${
              i === stepIdx
                ? 'bg-accent-soft text-accent-deep'
                : i < stepIdx
                  ? 'bg-success-soft text-success'
                  : 'bg-inset text-zinc-400'
            }`}
          >
            {step.label}
          </div>
        ))}
      </div>
      <div className="text-[12px] font-medium text-ink">{formatBranchState(state, report)}</div>
      {branchName && <div className="truncate font-mono text-[11px] text-ink">分支：{branchName}</div>}
      {report ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-zinc-500">
          <span>持棒人：{isMine ? '你' : report.ownerName}</span>
          <span>机器：{report.host}</span>
          <span className="font-mono">本机 HEAD：{shortSha(report.localHead)}</span>
          <span className="font-mono">远程 HEAD：{shortSha(report.remoteHead)}</span>
          <span>未推送提交：{report.unpushedCount}</span>
          <span>未提交文件：{report.dirtyCount}</span>
          <span className="col-span-2">上报时间：{new Date(report.updatedAt).toLocaleString()}</span>
        </div>
      ) : (
        <div className="text-[11px] leading-relaxed text-zinc-500">
          {branchName ? '持棒人本机还没有上报分支状态。' : '持棒人在本机开工后显示分支。'}
        </div>
      )}
      <div className="rounded-xl bg-inset px-2.5 py-1.5 text-[11px] leading-relaxed text-zinc-500">
        代码以远程分支为准。提交、推送、回退、rebase 和合并都在{where}进行；交棒时会自动提交并推送需求分支，推送失败交棒不会发生。
      </div>
    </div>
  );
};

export const SpecRightPanel: React.FC<SpecRightPanelProps> = ({
  requirement,
  specs,
  runs,
  subtasks,
  logs,
  evidences,
  checkpoints,
  branchReport = null,
  myActorId = null,
  actorsById,
  onSaveSpec,
  onAttachEvidence,
  onEnsureWorktree,
  onRollbackWorktree,
  onDiscardFile,
  onQuoteDiffRef,
  onRestoreCheckpoint,
  onCreatePr,
  onMergeToMain,
  onSyncPrComments,
  onRunVerificationGate,
  onExportSpec,
  onExportReport,
  onFetchDiff,
  availableApps = [],
  onOpenInApp,
  onCheckMerge,
  bgSessions = [],
  defaultDevCommand = 'npm run dev',
  onStartBgSession,
  onStopBgSession,
  onReadBgSession,
  onOpenPreviewUrl,
  codeIsRemote = false,
  externalTab,
  onExternalTabHandled,
  onOpenFile,
}) => {
  const [tab, setTab] = useState<'overview' | 'spec' | 'tasks' | 'diff'>('overview');

  useEffect(() => {
    if (externalTab) {
      setTab(externalTab);
      onExternalTabHandled?.();
    }
  }, [externalTab, onExternalTabHandled]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [addingEvAcId, setAddingEvAcId] = useState<string | null>(null);
  const [evTitle, setEvTitle] = useState('');
  const [evContent, setEvContent] = useState('');
  const [devCommandInput, setDevCommandInput] = useState(defaultDevCommand);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [sessionLogText, setSessionLogText] = useState<string>('');

  useEffect(() => {
    setDevCommandInput(defaultDevCommand);
  }, [defaultDevCommand, requirement.id]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2600);
  };

  // Qoder-style Markdown Rendered vs Raw Source vs Split mode
  const latestSpec = specs[0] ?? null;
  const [docMode, setDocMode] = useState<'preview' | 'source' | 'split'>('preview');
  const [fullscreen, setFullscreen] = useState(false);
  const [draftMd, setDraftMd] = useState('');
  const [draftAc, setDraftAc] = useState<AcItem[]>([]);
  const [newAcText, setNewAcText] = useState('');
  const [saving, setSaving] = useState(false);
  const [gitActionBusy, setGitActionBusy] = useState<string | null>(null);
  const [lastCheck, setLastCheck] = useState<ManualCheckReceipt | null>(null);
  const verifyAction = 'verify:' + requirement.id;
  const [zoomedScreenshotUrl, setZoomedScreenshotUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isImeComposingEvent(e) || e.defaultPrevented) return;
      setFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen]);

  const isSourceActive = docMode === 'source' || docMode === 'split';

  useEffect(() => {
    setDraftMd(
      latestSpec?.contentMd ??
        `# ${requirement.id} ${requirement.title}\n\n## 背景与目标\n\n## 功能范围\n`
    );
    setDraftAc(latestSpec?.acChecklist ?? []);
    setDocMode('preview');
  }, [requirement.id, latestSpec?.id]);

  const { diffText, loadingDiff, mergePreflight, refreshDiff } = useWorktreeChanges(
    requirement, tab === 'diff' && !codeIsRemote,
    { onFetchDiff, onCheckMerge: requirement.branchName ? onCheckMerge : undefined }
  );

  const cycleAcStatus = (idx: number) => {
    setDraftAc((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = item.status === 'todo' ? 'passed' : item.status === 'passed' ? 'failed' : 'todo';
        return { ...item, status: next };
      })
    );
  };

  const addAcItem = () => {
    if (!newAcText.trim()) return;
    setDraftAc((prev) => [
      ...prev,
      { id: nextAcId(prev), text: newAcText.trim(), status: 'todo' },
    ]);
    setNewAcText('');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSpec({
        contentMd: draftMd,
        acChecklist: draftAc,
        changeSummary: '人工编辑需求文档',
      });
      if (!fullscreen) setDocMode('preview');
    } finally {
      setSaving(false);
    }
  };

  const renderEvidenceItem = (ev: VerificationEvidence) => {
    let parsedShot: {
      dataUrl?: string;
      url?: string;
      title?: string;
      consoleErrors?: string[];
      pageErrors?: string[];
    } | null = null;
    if (ev.content.startsWith('data:image/')) {
      parsedShot = { dataUrl: ev.content };
    } else if (ev.kind === 'screenshot' && ev.content.trim().startsWith('{')) {
      try {
        parsedShot = JSON.parse(ev.content) as {
          dataUrl?: string;
          url?: string;
          title?: string;
          consoleErrors?: string[];
          pageErrors?: string[];
        };
      } catch {
        parsedShot = null;
      }
    }
    const errorCount =
      (parsedShot?.consoleErrors?.length ?? 0) + (parsedShot?.pageErrors?.length ?? 0);

    return (
      <details
        key={ev.id}
        open={Boolean(parsedShot?.dataUrl)}
        className="mt-1.5 rounded-xl bg-inset px-2.5 py-1.5 text-[11px] ring-1 ring-inset ring-black/[0.04]"
      >
        <summary className="flex cursor-pointer items-center justify-between font-medium text-zinc-700">
          <span className="inline-flex min-w-0 items-center gap-1 truncate">
            <Paperclip className="h-3 w-3 shrink-0 text-success" />
            <span className="truncate">{ev.title}</span>
          </span>
          <span className="ml-2 shrink-0 text-[10px] text-zinc-400">{ev.createdBy}</span>
        </summary>
        {parsedShot?.dataUrl ? (
          <div className="mt-2 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
              {parsedShot.url && (
                <span className="truncate font-mono text-zinc-500">{parsedShot.url}</span>
              )}
              <span
                className={`rounded-full px-2 py-0.5 font-medium ${
                  errorCount === 0
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-700'
                }`}
              >
                {errorCount === 0 ? '0 Console 异常' : `${errorCount} 条前端报错`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setZoomedScreenshotUrl(parsedShot!.dataUrl!)}
              title="点击放大查看实测截图"
              className="group relative block w-full overflow-hidden rounded-lg bg-white ring-1 ring-black/[0.08]"
            >
              <img
                data-testid="evidence-screenshot-img"
                src={parsedShot.dataUrl}
                alt={ev.title}
                className="max-h-48 w-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.01]"
              />
            </button>
            {errorCount > 0 && (
              <pre className="max-h-24 overflow-auto rounded-lg bg-amber-50/70 p-2 font-mono text-[10px] text-amber-900">
                {[...(parsedShot.pageErrors ?? []), ...(parsedShot.consoleErrors ?? [])].join('\n')}
              </pre>
            )}
          </div>
        ) : (
          <pre className="mt-1.5 max-h-32 overflow-auto rounded-lg bg-white p-2 font-mono text-[10px] text-zinc-600">
            {ev.content}
          </pre>
        )}
      </details>
    );
  };

  const renderSpecBody = (isFullscreen: boolean) => {
    const acIds = new Set(draftAc.map((a) => a.id));
    const generalEvidences = evidences.filter((ev) => !acIds.has(ev.acId));
    return (
    <div className={isFullscreen ? 'mx-auto max-w-5xl space-y-5' : 'space-y-4'}>
      {/* Qoder-style Toolbar: Rendered Markdown | Raw Source | Split (fullscreen) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[12px] text-zinc-500">
        <div className="flex items-center gap-2">
          <span className="font-mono font-medium text-ink">
            {latestSpec ? `v${latestSpec.version}` : '草稿'}
          </span>
          {latestSpec?.isLocked ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success">
              <Lock className="h-2.5 w-2.5" /> 已锁定
            </span>
          ) : (
            <span className="rounded-full bg-black/[0.05] px-2 py-0.5 font-mono text-[10px] text-zinc-500">
              .kite/specs/{requirement.id}.md
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Rendered / Source / Split Segmented Toggle */}
          <SegmentedControl
            options={[
              { key: 'preview', label: '渲染' },
              { key: 'source', label: '源文件' },
              ...(isFullscreen ? [{ key: 'split' as const, label: '分屏对照' }] : []),
            ]}
            value={docMode}
            onChange={setDocMode}
            textClass="text-[11px]"
          />

          {isSourceActive && (
            <button
              disabled={saving}
              onClick={() => void handleSave()}
              className="btn-primary inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium"
            >
              <Check className="h-3 w-3" />
              <span>{saving ? '保存中...' : '保存'}</span>
            </button>
          )}

          {!isFullscreen && (
            <button
              onClick={async () => {
                const res = await onExportSpec();
                if (res.saved) showToast('已下载 Living Spec (.md)');
              }}
              title="下载 Living Spec (.md)"
              className="rounded-full bg-white p-1.5 text-zinc-500 shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.05] transition-all duration-150 hover:text-ink hover:shadow-[0_2px_6px_rgba(0,0,0,0.1)] active:scale-90"
            >
              <Download className="h-3 w-3" />
            </button>
          )}

          {!isFullscreen && (
            <button
              onClick={() => {
                setDocMode('split');
                setFullscreen(true);
              }}
              title="全屏分屏编辑文档"
              className="rounded-full bg-white p-1.5 text-zinc-500 shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.05] transition-all duration-150 hover:text-ink hover:shadow-[0_2px_6px_rgba(0,0,0,0.1)] active:scale-90"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* AC Checklist */}
      <div className="rounded-[18px] bg-white p-4 shadow-card ring-1 ring-black/[0.05]">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[12px] font-semibold text-ink">验收标准 (AC)</h3>
          <span className="text-[11px] tabular-nums text-zinc-400">
            {draftAc.filter((a) => a.status === 'passed').length} / {draftAc.length}
          </span>
        </div>

        <ul className="space-y-2">
          {draftAc.map((ac, idx) => (
            <li key={ac.id} className="group flex items-start gap-2.5 text-[12px]">
              <button
                type="button"
                onClick={async () => {
                  const nextList = draftAc.map((item, i) => {
                    if (i !== idx) return item;
                    const nextStatus: AcItem['status'] =
                      item.status === 'todo'
                        ? 'passed'
                        : item.status === 'passed'
                          ? 'failed'
                          : 'todo';
                    return { ...item, status: nextStatus };
                  });
                  setDraftAc(nextList);
                  if (!isSourceActive) {
                    await onSaveSpec({
                      contentMd: latestSpec?.contentMd ?? draftMd,
                      acChecklist: nextList,
                      changeSummary: `更新验收项 ${ac.id} 状态`,
                    });
                  }
                }}
                title="点击切换验收状态"
                className="mt-0.5 shrink-0 transition-transform duration-150 ease-spring active:scale-90"
              >
                {ac.status === 'passed' ? (
                  <CheckCircle2 className="h-4 w-4 text-success" />
                ) : ac.status === 'failed' ? (
                  <XCircle className="h-4 w-4 text-danger" />
                ) : (
                  <Circle className="h-4 w-4 text-zinc-300 transition-colors duration-150 hover:text-zinc-500" />
                )}
              </button>
              <div className="min-w-0 flex-1">
                {isSourceActive ? (
                  <input
                    value={ac.text}
                    onChange={(e) =>
                      setDraftAc((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, text: e.target.value } : x))
                      )
                    }
                    className="input-field w-full rounded-md px-2 py-1 text-[12px] text-ink outline-none"
                  />
                ) : (
                  <span className="text-zinc-800">{ac.text}</span>
                )}
                {ac.evidence && (
                  <div className="mt-0.5 text-[11px] text-zinc-400">{ac.evidence}</div>
                )}

                {/* First-Class Structured Verification Evidences */}
                {evidences.filter((ev) => ev.acId === ac.id).map(renderEvidenceItem)}

                {addingEvAcId === ac.id ? (
                  <div className="mt-2 animate-pop-in space-y-1.5 rounded-xl bg-inset p-2">
                    <input
                      value={evTitle}
                      onChange={(e) => setEvTitle(e.target.value)}
                      placeholder="证据标题（如：单测输出 / 接口响应）"
                      className="input-field w-full rounded-lg bg-white px-2 py-1 text-[11px] outline-none"
                    />
                    <textarea
                      rows={2}
                      value={evContent}
                      onChange={(e) => setEvContent(e.target.value)}
                      placeholder="贴入真实测试日志、响应 JSON 或验证截图路径..."
                      className="input-field w-full rounded-lg bg-white px-2 py-1 font-mono text-[11px] outline-none"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAddingEvAcId(null)}
                        className="rounded-full px-2 py-0.5 text-[10px] text-zinc-500 transition-colors duration-150 hover:bg-black/[0.05]"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!evTitle.trim() || !evContent.trim()) return;
                          await onAttachEvidence({
                            acId: ac.id,
                            kind: 'test_log',
                            title: evTitle.trim(),
                            content: evContent.trim(),
                          });
                          setEvTitle('');
                          setEvContent('');
                          setAddingEvAcId(null);
                          showToast(`已为 ${ac.id} 挂载验证证据`);
                        }}
                        className="btn-primary rounded-full px-2.5 py-0.5 text-[10px]"
                      >
                        保存证据
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingEvAcId(ac.id)}
                    className="mt-1 inline-flex items-center gap-1 text-[10px] text-zinc-400 transition-colors duration-150 hover:text-accent"
                  >
                    <Paperclip className="h-2.5 w-2.5" />
                    <span>挂载验证证据</span>
                  </button>
                )}
              </div>
              {isSourceActive && (
                <button
                  type="button"
                  onClick={() => setDraftAc((prev) => prev.filter((_, i) => i !== idx))}
                  className="rounded p-1 text-zinc-300 transition-colors duration-150 hover:bg-danger-soft hover:text-danger"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </li>
          ))}
        </ul>

        {generalEvidences.length > 0 && (
          <div className="mt-2.5 space-y-1.5 border-t border-black/[0.05] pt-2">
            <div className="text-[11px] font-medium text-zinc-500">宿主门禁与预览实证</div>
            {generalEvidences.map(renderEvidenceItem)}
          </div>
        )}

        {isSourceActive && (
          <div className="mt-3 flex items-center gap-1.5">
            <input
              value={newAcText}
              onChange={(e) => setNewAcText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isImeComposingEvent(e)) {
                  e.preventDefault();
                  addAcItem();
                }
              }}
              placeholder="新增一条验收标准，回车添加..."
              className="input-field flex-1 rounded-xl px-3 py-1.5 text-[12px] text-ink outline-none"
            />
            <button
              type="button"
              onClick={addAcItem}
              className="btn-soft rounded-full p-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Living Spec Body: Rendered Markdown vs Raw Source vs Split */}
      {docMode === 'split' && isFullscreen ? (
        <div className="grid grid-cols-2 gap-4">
          <div className="rounded-[18px] bg-white p-5 shadow-card ring-1 ring-black/[0.05]">
            <div className="mb-2 text-[11px] font-medium text-zinc-400">Markdown 源文件</div>
            <textarea
              value={draftMd}
              onChange={(e) => setDraftMd(e.target.value)}
              rows={24}
              className="w-full resize-none bg-transparent font-mono text-[13px] leading-[1.7] text-ink outline-none"
            />
          </div>
          <div className="rounded-[18px] bg-white p-5 shadow-card ring-1 ring-black/[0.05]">
            <div className="mb-2 text-[11px] font-medium text-zinc-400">实时渲染预览</div>
            <MarkdownView content={draftMd} onOpenFile={onOpenFile} />
          </div>
        </div>
      ) : (
        <div className="rounded-[18px] bg-white p-4 shadow-card ring-1 ring-black/[0.05]">
          {docMode === 'source' ? (
            <textarea
              value={draftMd}
              onChange={(e) => setDraftMd(e.target.value)}
              rows={isFullscreen ? 24 : 15}
              placeholder="使用 Markdown 源文件格式编写需求规格..."
              className="w-full resize-none bg-transparent font-mono text-[13px] leading-[1.7] text-ink outline-none"
            />
          ) : latestSpec || draftMd.trim() ? (
            <div
              onDoubleClick={() => setDocMode('source')}
              title="双击切换为源文件编辑"
              className="cursor-text"
            >
              <MarkdownView content={latestSpec?.contentMd ?? draftMd} onOpenFile={onOpenFile} />
            </div>
          ) : (
            <div
              onClick={() => setDocMode('source')}
              className="flex h-40 cursor-pointer flex-col items-center justify-center text-center"
            >
              <SFDocIcon className="mb-2 h-6 w-6 text-zinc-300" />
              <p className="text-[13px] font-medium text-zinc-600">点击编写需求文档</p>
              <p className="mt-1 text-[11px] text-zinc-400">
                支持 Markdown 渲染预览与源文件格式自由切换
              </p>
            </div>
          )}
        </div>
      )}
    </div>
    );
  };

  return (
    <>
      <aside className="flex h-full w-[380px] shrink-0 flex-col border-l border-black/[0.06] bg-canvas">
        {/* macOS Native Segmented Control */}
        <div className="px-4 py-3">
          <SegmentedControl
            options={[
              { key: 'overview', label: '概览' },
              { key: 'spec', label: '文档' },
              { key: 'tasks', label: `任务 (${subtasks.length})` },
              { key: 'diff', label: '变更' },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {toastMsg && (
            <div className="mb-3 animate-pop-in rounded-xl bg-ink px-3 py-2 text-[11px] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_16px_rgba(0,0,0,0.18)]">
              {toastMsg}
            </div>
          )}

          {tab === 'overview' && (
            <div key="overview" className="animate-panel-in space-y-3">
              {/* Antigravity-inspired Overview Inspector Card */}
              <div className="overflow-hidden rounded-[20px] bg-white shadow-card ring-1 ring-black/[0.06]">
                <div className="flex items-center justify-between px-4 pb-1.5 pt-3.5 text-[11px] font-medium text-zinc-400">
                  <span>Overview</span>
                  <span className="font-mono text-[10px]">{requirement.id}</span>
                </div>
                <div className="divide-y divide-black/[0.04] px-2 pb-2">
                  <button
                    type="button"
                    onClick={() => setTab('spec')}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2.5 text-left transition hover:bg-zinc-50"
                  >
                    <span className="flex items-center gap-2.5 text-[13px] font-medium text-zinc-800">
                      <FileText className="h-4 w-4 text-zinc-500" strokeWidth={1.6} />
                      <span>需求文档 (Spec)</span>
                    </span>
                    <span className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <span>{latestSpec ? `v${latestSpec.version}` : '草稿'}</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('diff')}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2.5 text-left transition hover:bg-zinc-50"
                  >
                    <span className="flex items-center gap-2.5 text-[13px] font-medium text-zinc-800">
                      <FileCode2 className="h-4 w-4 text-zinc-500" strokeWidth={1.6} />
                      <span>代码审查 (Review & Diff)</span>
                    </span>
                    <span className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <span>{requirement.branchName || '未建分支'}</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('tasks')}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2.5 text-left transition hover:bg-zinc-50"
                  >
                    <span className="flex items-center gap-2.5 text-[13px] font-medium text-zinc-800">
                      <ListChecks className="h-4 w-4 text-zinc-500" strokeWidth={1.6} />
                      <span>验收标准与子任务</span>
                    </span>
                    <span className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <span>
                        {draftAc.filter((a) => a.status === 'passed').length}/{draftAc.length} AC
                      </span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDocMode('split');
                      setFullscreen(true);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2.5 text-left transition hover:bg-zinc-50"
                  >
                    <span className="flex items-center gap-2.5 text-[13px] font-medium text-zinc-800">
                      <Maximize2 className="h-4 w-4 text-zinc-500" strokeWidth={1.6} />
                      <span>全屏共编画布</span>
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                  </button>
                </div>

                {/* Pull Requests Section */}
                <div className="border-t border-black/[0.06] px-4 py-3">
                  <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-zinc-400">
                    <span>Pull Requests</span>
                    <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                      {requirement.prUrl ? 1 : 0}
                    </span>
                  </div>
                  {requirement.prUrl ? (
                    <a
                      href={requirement.prUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-[12px] font-medium text-violet-700 transition hover:bg-violet-50/70"
                    >
                      <GitPullRequest className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{requirement.prUrl}</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setTab('diff')}
                      className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-[12px] text-zinc-500 transition hover:bg-zinc-50 hover:text-zinc-800"
                    >
                      <GitPullRequest className="h-3.5 w-3.5 text-zinc-400" />
                      <span>进入代码变更页创建 PR / 合并主分支</span>
                    </button>
                  )}
                </div>

                {/* Recent Runs / Activity Section */}
                <div className="border-t border-black/[0.06] px-4 py-3">
                  <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-zinc-400">
                    <span>运行记录与检查点</span>
                    <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                      {runs.length}
                    </span>
                  </div>
                  {runs.length === 0 ? (
                    <div className="px-2 py-1 text-[11.5px] text-zinc-400">暂无运行记录</div>
                  ) : (
                    <div className="space-y-1">
                      {runs.slice(0, 3).map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center justify-between rounded-lg px-2 py-1 text-[11.5px] text-zinc-700"
                        >
                          <span className="flex min-w-0 items-center gap-1.5 truncate">
                            <Terminal className="h-3 w-3 shrink-0 text-zinc-400" />
                            <span className="truncate">
                              {actorsById.get(r.actorId)?.name ?? r.actorId} · {r.stage}
                            </span>
                          </span>
                          <span className="shrink-0 tabular-nums text-[10.5px] text-zinc-400">
                            {r.status === 'completed' ? '完成' : r.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Clean Spec Snapshot Preview */}
              {latestSpec && (
                <div
                  onClick={() => setTab('spec')}
                  className="cursor-pointer rounded-[20px] bg-white p-4 shadow-card ring-1 ring-black/[0.06] transition hover:ring-black/[0.12]"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-ink">
                      Living Spec v{latestSpec.version}
                    </span>
                    <span className="text-[11px] text-zinc-400">点击展开全文 →</span>
                  </div>
                  <div className="line-clamp-6 text-[12px] leading-relaxed text-zinc-600">
                    <MarkdownView content={latestSpec.contentMd} />
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'spec' && <div key="spec" className="animate-panel-in">{renderSpecBody(false)}</div>}

          {tab === 'diff' && (
            <div key="diff" className="animate-panel-in space-y-3">
              <div className="rounded-[18px] bg-white p-3.5 text-[12px] shadow-card ring-1 ring-black/[0.05]">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                    <SFBranchIcon className="h-3.5 w-3.5 text-zinc-400" />
                    {codeIsRemote ? '需求分支' : '独立工作区'}
                  </span>
                  {!codeIsRemote && !requirement.worktreePath && (
                    <button
                      onClick={onEnsureWorktree}
                      className="btn-soft rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                    >
                      立即创建
                    </button>
                  )}
                </div>
                {codeIsRemote ? (
                  <BranchStatusBoard requirement={requirement} report={branchReport} myActorId={myActorId} />
                ) : (
                  <div className="truncate font-mono text-[11px] text-zinc-500">
                    {requirement.worktreePath ?? '进入开发阶段后自动隔离创建'}
                  </div>
                )}
                {!codeIsRemote && requirement.branchName && (
                  <div className="mt-1 font-mono text-[11px] text-ink">
                    分支：{requirement.branchName}
                  </div>
                )}
                {requirement.prUrl && (
                  <div className="mt-1 truncate font-mono text-[11px] text-info">
                    PR/MR：
                    <a
                      href={requirement.prUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="underline decoration-info/40 hover:decoration-info"
                    >
                      {requirement.prUrl}
                    </a>
                  </div>
                )}

                {!codeIsRemote && onOpenInApp && availableApps.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-black/[0.05] pt-2.5">
                    <span className="text-[10.5px] text-zinc-400">本地打开：</span>
                    {availableApps.map((appItem) => (
                      <button
                        key={appItem.id}
                        type="button"
                        onClick={async () => {
                          const res = await onOpenInApp(appItem.id);
                          showToast(res.message);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-zinc-100/90 px-2 py-1 text-[11px] font-medium text-zinc-700 ring-1 ring-inset ring-black/[0.05] transition hover:bg-zinc-900 hover:text-white active:scale-95"
                      >
                        {appItem.kind === 'terminal' ? (
                          <Terminal className="h-3 w-3" />
                        ) : (
                          <ExternalLink className="h-3 w-3" />
                        )}
                        <span>{appItem.label}</span>
                      </button>
                    ))}
                  </div>
                )}

                {!codeIsRemote && mergePreflight && (
                  <div
                    className={`mt-2.5 rounded-xl px-2.5 py-2 text-[11px] ring-1 ring-inset ${
                      mergePreflight.ok && mergePreflight.clean && !mergePreflight.uncommittedFiles
                        ? 'bg-emerald-50/80 text-emerald-800 ring-emerald-600/20'
                        : 'bg-amber-50/90 text-amber-900 ring-amber-600/25'
                    }`}
                  >
                    <div className="font-medium" data-testid="merge-preflight">
                      {mergePreflight.message || (!mergePreflight.ok
                        ? '无法完成合并预检，请刷新重试。'
                        : mergePreflight.clean
                          ? '合并预检通过 · 与主分支无冲突'
                          : `检测到 ${mergePreflight.conflictingFiles.length} 个合并冲突文件`)}
                    </div>
                    {!mergePreflight.clean && mergePreflight.conflictingFiles.length > 0 && (
                      <div className="mt-1 font-mono text-[10.5px] text-amber-800/90">
                        {mergePreflight.conflictingFiles.slice(0, 5).join(', ')}
                        {mergePreflight.conflictingFiles.length > 5
                          ? ` 等 ${mergePreflight.conflictingFiles.length} 个文件`
                          : ''}
                      </div>
                    )}
                  </div>
                )}

                {/* One-Click GitHub PR / GitLab MR (zero-glab fallback) + Local Merge + Review Sync */}
                {!codeIsRemote && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={gitActionBusy !== null}
                    onClick={async () => {
                      setGitActionBusy('pr');
                      try {
                        const res = await onCreatePr();
                        showToast(res.message);
                        void refreshDiff();
                      } finally {
                        setGitActionBusy(null);
                      }
                    }}
                    title="GitHub 自动走 gh；GitLab 无需 glab，自动通过 git push -o merge_request.create 创建 MR"
                    className="btn-primary inline-flex flex-1 items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium disabled:opacity-60"
                  >
                    <GitPullRequest className="h-3 w-3" />
                    <span>{gitActionBusy === 'pr' ? '创建中...' : '一键提 PR / MR'}</span>
                  </button>
                  {onMergeToMain && requirement.branchName && (
                    <button
                      type="button"
                      disabled={gitActionBusy !== null}
                      onClick={async () => {
                        setGitActionBusy('merge');
                        try {
                          const res = await onMergeToMain();
                          showToast(res.message);
                          void refreshDiff();
                        } finally {
                          setGitActionBusy(null);
                        }
                      }}
                      title="直接把当前需求分支合并回本地主分支"
                      className="btn-soft inline-flex flex-1 items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium disabled:opacity-60"
                    >
                      <GitMerge className="h-3 w-3" />
                      <span>{gitActionBusy === 'merge' ? '合并中...' : '合并主分支'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={gitActionBusy !== null}
                    onClick={async () => {
                      setGitActionBusy('sync');
                      try {
                        const res = await onSyncPrComments();
                        showToast(res.message);
                        void refreshDiff();
                      } finally {
                        setGitActionBusy(null);
                      }
                    }}
                    className="btn-soft inline-flex flex-1 items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium disabled:opacity-60"
                  >
                    <MessageSquarePlus className="h-3 w-3" />
                    <span>{gitActionBusy === 'sync' ? '拉取中...' : '拉取 PR 评论'}</span>
                  </button>
                  {onRunVerificationGate && (
                    <button
                      type="button"
                      disabled={gitActionBusy !== null}
                      data-testid="run-verify-gate-btn"
                      onClick={async () => {
                        setGitActionBusy(verifyAction);
                        setLastCheck(null);
                        const scope = { requirementId: requirement.id, worktreePath: requirement.worktreePath };
                        try {
                          const { message, runs } = await onRunVerificationGate();
                          // A preview probe can succeed without a single project check.
                          // Keep the host's verdict, without retaining raw process output.
                          setLastCheck({
                            ...scope,
                            finishedAt: new Date().toLocaleString(),
                            message,
                            runs: runs.map(({ command, exitCode, durationMs }) => ({ command, exitCode, durationMs })),
                          });
                        } catch {
                          setLastCheck({
                            ...scope,
                            finishedAt: new Date().toLocaleString(),
                            message: '未取得检查结果。请检查工作区连接后重试。',
                            runs: [],
                          });
                        } finally {
                          setGitActionBusy(null);
                          void refreshDiff();
                        }
                      }}
                      title={`运行 .kite/verify.json 并检查本地预览服务。${desktop.projectCommandNotice}`}
                      className="btn-soft inline-flex flex-1 items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200/80 hover:bg-emerald-50 disabled:opacity-60"
                    >
                      <ShieldCheck className="h-3 w-3 text-emerald-600" />
                      <span>{gitActionBusy === verifyAction ? '实测中...' : '运行宿主门禁'}</span>
                    </button>
                  )}
                </div>
                )}
                {!codeIsRemote && onRunVerificationGate && desktop.windows && (
                  <p className="mt-2 text-[11px] leading-relaxed text-amber-800">
                    {desktop.projectCommandNotice}
                  </p>
                )}
                {!codeIsRemote && onRunVerificationGate && lastCheck?.requirementId === requirement.id &&
                  lastCheck.worktreePath === requirement.worktreePath && (
                    <div role="status" data-testid="manual-check-result"
                      className="mt-2 rounded-xl bg-zinc-50 p-2.5 text-[11px] text-zinc-700 ring-1 ring-inset ring-black/5">
                      <div className="mb-1 text-zinc-500">上次手动检查 · {lastCheck.finishedAt}</div>
                      <div className="break-words font-medium text-ink">{lastCheck.message}</div>
                      {lastCheck.runs.map(({ command, exitCode, durationMs }, index) => (
                        <div key={index} className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 font-mono">
                          <code className="min-w-0 break-all">{command}</code>
                          <span className={exitCode === 0 ? 'text-emerald-800' : 'text-red-700'}>
                            {exitCode == null ? '无退出码' : `exit ${exitCode}`} · {durationMs} ms
                          </span>
                        </div>
                      ))}
                      <div className="mt-1.5 text-zinc-500">代码或配置变化后，请重新检查。</div>
                    </div>
                  )}
                {evidences.some((ev) => ev.kind === 'screenshot') && (
                  <div className="mt-2.5 border-t border-black/[0.05] pt-2">
                    {evidences
                      .filter((ev) => ev.kind === 'screenshot')
                      .slice(0, 3)
                      .map(renderEvidenceItem)}
                  </div>
                )}
              </div>

              {/* Background Dev Server / Preview Sessions */}
              {!codeIsRemote && onStartBgSession && (
                <div className="rounded-[18px] bg-white p-3.5 text-[12px] shadow-card ring-1 ring-black/[0.05]">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                      <Terminal className="h-3.5 w-3.5 text-zinc-400" />
                      <span>后台预览进程</span>
                    </span>
                    {bgSessions.some((s) => s.status === 'running') && (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                        运行中
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={devCommandInput}
                      onChange={(e) => setDevCommandInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !isImeComposingEvent(e)) {
                          e.preventDefault();
                          void (async () => {
                            try {
                              await onStartBgSession(devCommandInput);
                              showToast('已启动后台预览进程');
                            } catch (err) {
                              showToast(err instanceof Error ? err.message : String(err));
                            }
                          })();
                        }
                      }}
                      placeholder="例如：pnpm dev"
                      className="input-field min-w-0 flex-1 rounded-xl px-2.5 py-1.5 font-mono text-[11px] text-ink outline-none"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await onStartBgSession(devCommandInput);
                          showToast('已启动后台预览进程');
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : String(err));
                        }
                      }}
                      className="btn-primary inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium"
                    >
                      <Play className="h-3 w-3" />
                      <span>启动</span>
                    </button>
                  </div>

                  {bgSessions.length > 0 && (
                    <div className="mt-2.5 space-y-2">
                      {bgSessions.map((sess) => {
                        const isExpanded = expandedSessionId === sess.sessionId;
                        return (
                          <div
                            key={sess.sessionId}
                            className="rounded-xl bg-inset/85 p-2.5 text-[11px] ring-1 ring-inset ring-black/[0.04]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-mono font-medium text-ink">
                                $ {sess.command}
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                {onReadBgSession && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      if (isExpanded) {
                                        setExpandedSessionId(null);
                                        return;
                                      }
                                      const res = await onReadBgSession(sess.sessionId);
                                      setSessionLogText(res.output || '（暂无输出）');
                                      setExpandedSessionId(sess.sessionId);
                                    }}
                                    className="rounded-lg bg-white px-2 py-0.5 text-[10.5px] font-medium text-zinc-600 ring-1 ring-black/[0.06] hover:text-ink"
                                  >
                                    {isExpanded ? '收起日志' : '日志'}
                                  </button>
                                )}
                                {sess.status === 'running' && onStopBgSession ? (
                                  <button
                                    type="button"
                                    onClick={() => void onStopBgSession(sess.sessionId)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-0.5 text-[10.5px] font-medium text-rose-700 ring-1 ring-rose-200/80 hover:bg-rose-100"
                                  >
                                    <Square className="h-2.5 w-2.5 fill-current" />
                                    <span>停止</span>
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-zinc-400">
                                    {sess.status === 'stopped' ? '已停止' : `退出 (${sess.exitCode ?? 0})`}
                                  </span>
                                )}
                              </div>
                            </div>

                            {sess.previewUrls && sess.previewUrls.length > 0 && onOpenPreviewUrl && (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {sess.previewUrls.map((url) => (
                                  <button
                                    key={url}
                                    type="button"
                                    onClick={() => void onOpenPreviewUrl(url)}
                                    className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-emerald-800 ring-1 ring-inset ring-emerald-600/20 hover:bg-emerald-100"
                                  >
                                    <ExternalLink className="h-2.5 w-2.5" />
                                    <span>{url}</span>
                                  </button>
                                ))}
                              </div>
                            )}

                            {isExpanded && (
                              <pre className="mt-2 max-h-36 overflow-auto rounded-lg bg-zinc-900 p-2 font-mono text-[10.5px] leading-relaxed text-zinc-100">
                                {sessionLogText}
                              </pre>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Auto Git Checkpoints (Time-Travel Snapshots) */}
              {!codeIsRemote && checkpoints.length > 0 && (
                <div className="rounded-[18px] bg-white p-3.5 text-[12px] shadow-card ring-1 ring-black/[0.05]">
                  <div className="mb-2 flex items-center gap-1.5 font-medium text-ink">
                    <History className="h-3.5 w-3.5 text-zinc-400" />
                    <span>自动快照 (Git Checkpoints)</span>
                  </div>
                  <div className="space-y-1.5">
                    {checkpoints.slice(0, 5).map((cp) => (
                      <div
                        key={cp.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-inset px-2.5 py-1.5 text-[11px] transition-shadow duration-150 hover:shadow-[0_1px_4px_rgba(0,0,0,0.06)]"
                      >
                        <div className="min-w-0">
                          <span className="mr-1.5 font-mono font-semibold text-ink">
                            {cp.commitSha}
                          </span>
                          <span className="truncate text-zinc-600">{cp.label}</span>
                        </div>
                        <button
                          onClick={async () => {
                            const res = await onRestoreCheckpoint(cp.id);
                            showToast(res.message);
                            await refreshDiff();
                          }}
                          className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-danger ring-1 ring-black/[0.05] transition-all duration-150 hover:bg-danger-soft active:scale-95"
                        >
                          回退
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!codeIsRemote && (<>
              <div className="flex items-center justify-between px-1">
                <span className="text-[12px] text-zinc-500">变更预览</span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={async () => {
                      const res = await onRollbackWorktree();
                      showToast(res.message);
                      await refreshDiff();
                    }}
                    title="回滚当前工作区未提交改动"
                    className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] text-danger shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.04] transition-all duration-150 hover:bg-danger-soft active:scale-95"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>回滚改动</span>
                  </button>
                  <button
                    onClick={refreshDiff}
                    title="刷新变更和合并预检"
                    className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] text-zinc-600 shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.04] transition-all duration-150 hover:text-zinc-900 hover:shadow-[0_2px_6px_rgba(0,0,0,0.1)] active:scale-95"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingDiff ? 'animate-spin' : ''}`} />
                    <span>刷新</span>
                  </button>
                </div>
              </div>

              <StructuredDiffViewer
                rawDiff={diffText}
                emptyFallback={loadingDiff ? '正在读取变更…' : '暂无未提交变更'}
                onQuoteRef={onQuoteDiffRef}
                onDiscardFile={
                  onDiscardFile
                    ? async (filePath) => {
                        const res = await onDiscardFile(filePath);
                        showToast(res.message);
                        await refreshDiff();
                        return res;
                      }
                    : undefined
                }
              />
              </>)}

              {codeIsRemote && (
                <>
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[12px] text-zinc-500">变更预览（持棒人本机上传，相对分叉点，含未推送）</span>
                  </div>
                  {branchReport?.diffStat && (
                    <pre className="overflow-auto rounded-[14px] bg-inset px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-600">
                      {branchReport.diffStat}
                    </pre>
                  )}
                  <StructuredDiffViewer
                    rawDiff={branchReport?.diff ?? ''}
                    emptyFallback={
                      branchReport
                        ? '相对分叉点没有改动'
                        : '持棒人本机还没有上传需求分支的改动'
                    }
                    onQuoteRef={onQuoteDiffRef}
                  />
                </>
              )}
            </div>
          )}

          {tab === 'tasks' && (
            <div key="tasks" className="animate-panel-in space-y-4">
              <div className="space-y-2">
                <div className="px-1 text-[11px] font-semibold text-zinc-500">
                  拆分任务包 ({subtasks.filter((s) => s.status === 'done').length}/{subtasks.length})
                </div>
                {subtasks.length === 0 ? (
                  <div className="rounded-[16px] border border-dashed border-black/[0.08] bg-white/60 p-4 text-center text-[11px] text-zinc-400">
                    架构师在技术方案阶段会自动拆分 BE / FE / QA 子任务
                  </div>
                ) : (
                  subtasks.map((s, idx) => {
                    const owner = s.ownerActorId ? actorsById.get(s.ownerActorId) : null;
                    return (
                      <div
                        key={s.id}
                        className="animate-rise-in rounded-[15px] bg-white p-3 text-[12px] shadow-card ring-1 ring-black/[0.05] transition-shadow duration-200 hover:shadow-card-hover"
                        style={{ animationDelay: `${Math.min(idx, 6) * 50}ms` }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-ink">
                            {s.id}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              SUBTASK_STATUS_CLS[s.status] ?? 'bg-inset text-zinc-600'
                            }`}
                          >
                            {SUBTASK_STATUS_LABELS[s.status]}
                          </span>
                        </div>
                        <div className="mt-1 text-zinc-800">{s.title}</div>
                        <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
                          <span className="inline-flex items-center gap-1.5">
                            {owner && (
                              <>
                                <RoleAvatarBadge
                                  avatar={owner.avatar}
                                  roleKey={owner.roleKey}
                                  size="xs"
                                />
                                <span>{owner.name}</span>
                              </>
                            )}
                          </span>
                          <span>
                            {s.reviewRounds > 0 ? `评审第 ${s.reviewRounds} 轮` : s.acIds.join(', ')}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="space-y-1.5">
                <div className="px-1 text-[11px] font-semibold text-zinc-500">
                  流转轨迹（扁平日志）
                </div>
                <div className="rounded-[16px] bg-white p-3 shadow-card ring-1 ring-black/[0.05]">
                  {logs.length === 0 ? (
                    <p className="text-center text-[11px] text-zinc-400">暂无日志</p>
                  ) : (
                    <ul className="space-y-2 text-[11px]">
                      {logs.slice(0, 15).map((l) => (
                        <li key={l.id} className="flex items-start gap-2 text-zinc-600">
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-400">
                            {new Date(l.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          <span className="shrink-0 font-mono font-medium text-ink">
                            {l.tag}
                          </span>
                          <span className="min-w-0 flex-1">{l.text}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {runs.length > 0 && (
                <div className="px-1 text-[11px] tabular-nums text-zinc-400">
                  累计执行 {runs.length} 次 ·{' '}
                  {runs.reduce((sum, r) => sum + r.inputTokens + r.outputTokens, 0)} tokens
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Export Bar */}
        <div className="border-t border-black/[0.06] bg-white/80 px-4 py-2.5">
          <button
            onClick={async () => {
              const res = await onExportReport();
              if (res.saved) showToast('已下载完整交付报告 (.md)');
            }}
            className="btn-soft flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-[12px] font-medium"
          >
            <Download className="h-3.5 w-3.5 text-zinc-500" />
            <span>下载完整交付报告 (.md)</span>
          </button>
        </div>
      </aside>

      {/* Fullscreen Muse Document Canvas Modal */}
      {fullscreen && (
        <div
          data-modal-backdrop="true"
          className="fixed inset-0 z-50 flex animate-fade-in flex-col bg-[#F7F7F8]/98 backdrop-blur-xl"
        >
          <div className="flex h-13 items-center justify-between border-b border-black/[0.06] bg-white/80 px-6">
            <div className="flex items-center gap-2.5">
              <SFDocIcon className="h-4 w-4 text-zinc-500" />
              <span className="font-mono text-[12px] text-zinc-400">{requirement.id}</span>
              <span className="text-[14px] font-semibold text-ink">{requirement.title}</span>
            </div>
            <button
              onClick={() => setFullscreen(false)}
              className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-medium"
            >
              <X className="h-3.5 w-3.5" />
              <span>关闭全屏</span>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-8 py-8">{renderSpecBody(true)}</div>
        </div>
      )}

      {zoomedScreenshotUrl && (
        <div
          data-modal-backdrop="true"
          onClick={() => setZoomedScreenshotUrl(null)}
          className="fixed inset-0 z-[60] flex animate-fade-in items-center justify-center bg-black/70 p-8 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[88vh] max-w-[88vw] overflow-hidden rounded-2xl bg-white p-2 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setZoomedScreenshotUrl(null)}
              className="absolute right-4 top-4 z-10 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={zoomedScreenshotUrl}
              alt="浏览器实测截图预览"
              className="max-h-[84vh] max-w-[84vw] rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
};
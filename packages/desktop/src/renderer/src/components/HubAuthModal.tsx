import React, { useEffect, useState } from 'react';
import { isImeComposingEvent } from '../utils/ime';
import { Building2, CheckCircle2, LogOut, ShieldCheck, Sparkles, Wifi, WifiOff, X } from 'lucide-react';
import type { HubAuthInfo, HubConnectionStatus, TwinMode } from '@relay-space/core/shared';

interface HubAuthModalProps {
  open: boolean;
  status: HubConnectionStatus | null;
  onClose: () => void;
  onConnected: (status: HubConnectionStatus) => void;
  onDisconnected: (status: HubConnectionStatus) => void;
}

export const HubAuthModal: React.FC<HubAuthModalProps> = ({
  open,
  status,
  onClose,
  onConnected,
  onDisconnected,
}) => {
  const [tab, setTab] = useState<'register' | 'login'>('register');
  const [serverUrl, setServerUrl] = useState('http://127.0.0.1:7878');
  const [probeInfo, setProbeInfo] = useState<(HubAuthInfo & { serverUrl: string }) | null>(null);
  const [probing, setProbing] = useState(false);

  const [inviteCode, setInviteCode] = useState('');
  const [name, setName] = useState('');
  const [roleTitle, setRoleTitle] = useState('研发');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [twinMode, setTwinMode] = useState<TwinMode>('copilot');
  const [twinPrompt, setTwinPrompt] = useState('');
  const [twinSaved, setTwinSaved] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTwinSaved(false);
    if (status?.serverUrl) {
      setServerUrl(status.serverUrl);
    }
    if (status?.user) {
      setTwinMode(status.user.twinMode ?? 'copilot');
      setTwinPrompt(status.user.twinPrompt ?? '');
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImeComposingEvent(e) && !e.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, status?.serverUrl, status?.user?.twinMode, status?.user?.twinPrompt, onClose]);

  if (!open) return null;

  const handleProbe = async () => {
    setProbing(true);
    setError(null);
    try {
      const info = await window.relayApi.hubProbe(serverUrl);
      setProbeInfo(info);
      setServerUrl(info.serverUrl);
    } catch (err) {
      setProbeInfo(null);
      setError(`无法连接中台：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setProbing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const nextStatus =
        tab === 'register'
          ? await window.relayApi.hubRegister({
              serverUrl,
              inviteCode: inviteCode.trim() || undefined,
              email: email.trim(),
              name: name.trim(),
              roleTitle: roleTitle.trim() || '成员',
              password,
            })
          : await window.relayApi.hubLogin({
              serverUrl,
              email: email.trim(),
              password,
            });
      onConnected(nextStatus);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestore = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const next = await window.relayApi.restoreHubSession();
      if (next.mode !== 'hub') {
        setError('未能恢复登录。可以继续使用本地模式或重新登录。');
        return;
      }
      onConnected(next);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveTwin = async () => {
    setSubmitting(true);
    setError(null);
    setTwinSaved(false);
    try {
      const nextStatus = await window.relayApi.hubUpdateTwin({
        twinMode,
        twinPrompt: twinPrompt.trim(),
      });
      onConnected(nextStatus);
      setTwinSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const nextStatus = await window.relayApi.hubLogout();
      onDisconnected(nextStatus);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const isHubMode = status?.mode === 'hub' && status.user;

  return (
    <div
      data-modal-backdrop="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[460px] overflow-hidden rounded-[22px] bg-white/95 shadow-[0_24px_60px_rgba(0,0,0,0.18)] ring-1 ring-black/[0.08]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-black/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-900 text-white">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold text-zinc-900">企业协同中台</h2>
              <p className="text-[11px] text-zinc-500">
                {isHubMode
                  ? '已接入企业空间，实时同步需求与同事 @ 提醒'
                  : '连接公司中台，与同事共享需求群与通讯录'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {isHubMode ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-emerald-900">
                    {status.connected ? (
                      <Wifi className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <WifiOff className="h-4 w-4 text-amber-600" />
                    )}
                    <span>{status.companyName || '企业协同空间'}</span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      status.connected
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    {status.connected ? '实时在线' : '重连中...'}
                  </span>
                </div>
                <div className="mt-3 space-y-1 text-[12px] text-zinc-700">
                  <div>
                    当前员工：<span className="font-medium text-zinc-900">{status.user?.name}</span>
                    {status.user?.roleTitle ? `（${status.user.roleTitle}）` : ''}
                  </div>
                  <div>企业邮箱：{status.user?.email}</div>
                  <div className="truncate">中台地址：{status.serverUrl}</div>
                </div>
                <div className="mt-3 flex items-center gap-1.5 text-[11px] text-emerald-800/80">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>{status?.sessionSaved ? '登录信息已通过系统加密保存' : '登录信息仅在本次使用中有效'}</span>
                </div>
              </div>

              {/* Employee AI Digital Twin Settings */}
              <div className="rounded-2xl border border-violet-200/80 bg-violet-50/40 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-violet-950">
                    <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                    <span>我的 AI 数字分身</span>
                  </div>
                  {twinSaved && (
                    <span className="text-[11px] font-medium text-emerald-700">已保存</span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">
                  同事在群里 @ 你时，分身先做意图识别：轻咨询代答、任务自动起草方案，敏感审批只提醒你本人拍板。
                </p>
                <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl bg-white/80 p-1 ring-1 ring-violet-200/60">
                  {(
                    [
                      { id: 'off', label: '关闭分身' },
                      { id: 'copilot', label: '副驾起草' },
                      { id: 'autopilot', label: '自动托管' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setTwinMode(opt.id);
                        setTwinSaved(false);
                      }}
                      className={`rounded-lg py-1.5 text-[11.5px] font-medium transition ${
                        twinMode === opt.id
                          ? 'bg-violet-600 text-white shadow-xs'
                          : 'text-zinc-600 hover:bg-violet-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {twinMode !== 'off' && (
                  <textarea
                    rows={2}
                    value={twinPrompt}
                    onChange={(e) => {
                      setTwinPrompt(e.target.value);
                      setTwinSaved(false);
                    }}
                    placeholder="可选：给分身的个人指令（如「我负责前端与体验设计，回答尽量简洁并附验收项」）"
                    className="mt-2.5 w-full resize-none rounded-xl border border-violet-200/80 bg-white px-3 py-2 text-[12px] text-zinc-800 outline-none focus:border-violet-400"
                  />
                )}
                <div className="mt-2.5 flex justify-end">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSaveTwin}
                    className="rounded-xl bg-violet-600 px-3.5 py-1.5 text-[11.5px] font-medium text-white transition hover:bg-violet-700 disabled:opacity-50"
                  >
                    保存分身设置
                  </button>
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
                  {error}
                </div>
              )}

              {status.error && (
                <div className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
                  连接提示：{status.error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl px-4 py-2 text-[12px] font-medium text-zinc-600 hover:bg-zinc-100"
                >
                  关闭
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleLogout}
                  className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-[12px] font-medium text-white shadow-xs transition hover:bg-rose-700 disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>退出中台（切回本机单机）</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {status?.canRestoreSession && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleRestore}
                  className="w-full rounded-xl bg-zinc-900 px-4 py-2.5 text-[12px] font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
                >
                  恢复上次登录
                </button>
              )}
              {/* Server URL + Probe */}
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600">
                  中台地址 (Server URL)
                </label>
                <div className="flex gap-2">
                  <input
                    required
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="例如 http://10.36.1.88:7878"
                    className="flex-1 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-[12.5px] text-zinc-900 outline-none focus:border-zinc-400 focus:bg-white"
                  />
                  <button
                    type="button"
                    disabled={probing || !serverUrl.trim()}
                    onClick={handleProbe}
                    className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-[12px] font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50"
                  >
                    {probing ? '检测中...' : '检测连接'}
                  </button>
                </div>
                {probeInfo && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      已连通「{probeInfo.companyName}」
                      {probeInfo.inviteRequired ? '（首次加入需填公司邀请口令）' : ''}
                    </span>
                  </div>
                )}
              </div>

              {/* Register / Login tabs */}
              <div className="grid grid-cols-2 rounded-xl bg-zinc-100 p-1 text-[12px] font-medium">
                <button
                  type="button"
                  onClick={() => {
                    setTab('register');
                    setError(null);
                  }}
                  className={`rounded-lg py-1.5 transition ${
                    tab === 'register'
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-700'
                  }`}
                >
                  首次加入公司
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setError(null);
                  }}
                  className={`rounded-lg py-1.5 transition ${
                    tab === 'login'
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-700'
                  }`}
                >
                  已有账号登录
                </button>
              </div>

              {tab === 'register' && (
                <>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-600">
                      公司邀请口令 {probeInfo?.inviteRequired === false ? '（可选）' : ''}
                    </label>
                    <input
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                      placeholder="管理员部署中台时提供的邀请口令"
                      className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-[12.5px] text-zinc-900 outline-none focus:border-zinc-400 focus:bg-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-zinc-600">
                        姓名（群内 @ 显示名）
                      </label>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="如 张三"
                        className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-[12.5px] text-zinc-900 outline-none focus:border-zinc-400 focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-zinc-600">
                        岗位角色
                      </label>
                      <input
                        value={roleTitle}
                        onChange={(e) => setRoleTitle(e.target.value)}
                        placeholder="如 产品 / 研发 / 测试"
                        className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-[12.5px] text-zinc-900 outline-none focus:border-zinc-400 focus:bg-white"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600">企业邮箱</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-[12.5px] text-zinc-900 outline-none focus:border-zinc-400 focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600">
                  个人登录密码（至少 6 位，scrypt 加密保存）
                </label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="用于保护个人身份与审批操作"
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-[12.5px] text-zinc-900 outline-none focus:border-zinc-400 focus:bg-white"
                />
              </div>

              {error && (
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-zinc-400">
                  系统加密不可用时，仅本次登录有效
                </span>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-zinc-900 px-4 py-2 text-[12.5px] font-medium text-white shadow-xs transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  {submitting
                    ? '连接中...'
                    : tab === 'register'
                      ? '加入公司空间'
                      : '登录并接入'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

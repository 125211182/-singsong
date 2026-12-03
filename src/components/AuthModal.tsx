'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { UserProfileSummary } from '@/lib/textbook-catalog';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfileSummary | null;
  isAdmin: boolean;
  onAuthChange: (user: UserProfileSummary | null, isAdmin: boolean) => void;
}

const PLAN_LABELS: Record<string, { label: string; color: string }> = {
  free: { label: '免费体验教师', color: '#8e8e93' },
  semester: { label: '学期在线会员', color: '#0a84ff' },
  yearly: { label: '年度在线会员', color: '#ffd60a' },
};

export default function AuthModal({
  open,
  onClose,
  user,
  isAdmin,
  onAuthChange,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : { email, password, displayName, schoolName };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || '操作失败，请重试');
        return;
      }

      if (json.needsEmailConfirmation) {
        setInfoMsg(json.message || '注册成功，请查收邮箱验证链接后再登录');
        setMode('login');
        return;
      }

      // 同步拉取最新 /api/auth/me（含管理员识别）
      const meRes = await fetch('/api/auth/me');
      const meJson = await meRes.json();
      onAuthChange(meJson.user || json.user || null, Boolean(meJson.isAdmin));
      onClose();
    } catch {
      setErrorMsg('网络请求失败，请检查网络连接');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setSubmitting(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      onAuthChange(null, false);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const planMeta = PLAN_LABELS[user?.membershipPlan || 'free'] || PLAN_LABELS.free;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] rounded-2xl border border-[#333] bg-[#1a1a1d] p-6 text-[#e0e0e0] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-[#2c2c30] pb-3">
          <div>
            <h3 className="text-base font-bold text-white">
              {user ? '👤 教师账号与权益中心' : '📧 教师邮箱登录'}
            </h3>
            <p className="mt-0.5 text-[11px] text-[#888]">
              粤教花城版教材歌唱评分项目库 · 账号同步与后续会员/声点权益载体
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm text-[#888] hover:bg-[#2a2a2e] hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>

        {user ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#2f2f35] bg-[#222227] p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-white">
                    {user.displayName || user.email.split('@')[0]}
                  </div>
                  <div className="text-xs text-[#999]">{user.email}</div>
                  {user.schoolName && (
                    <div className="mt-0.5 text-[11px] text-[#777]">{user.schoolName}</div>
                  )}
                </div>
                <span
                  className="rounded-full px-2.5 py-1 text-[11px] font-bold"
                  style={{
                    color: planMeta.color,
                    background: 'rgba(255,255,255,0.06)',
                    border: `1px solid ${planMeta.color}44`,
                  }}
                >
                  {planMeta.label}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#303036] pt-3">
                <div className="rounded-lg bg-[#18181c] p-2.5 text-center">
                  <div className="text-[11px] text-[#888]">声点余额（离线买断）</div>
                  <div className="mt-0.5 text-lg font-extrabold text-[#ffd60a]">
                    {user.credits}
                  </div>
                </div>
                <div className="rounded-lg bg-[#18181c] p-2.5 text-center">
                  <div className="text-[11px] text-[#888]">赠送离线导出额度</div>
                  <div className="mt-0.5 text-lg font-extrabold text-[#30d158]">
                    {user.freeOfflineQuota} 首
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#2c2c32] bg-[#16161a] p-3 text-xs text-[#999] leading-relaxed">
              💡 <strong className="text-[#ccc]">双轨权益说明</strong>：在线年费/学期卡用于全库 1–6
              年级不限次课堂评测；离线 HTML 买断支持单课声点兑换或整册买断，后续版本升级可免费重导。
              兑换码激活功能将在阶段 2 正式开放。
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <Link
                  href="/library"
                  onClick={onClose}
                  className="rounded-lg border border-[#0a84ff]/40 bg-[#0a84ff]/15 px-3 py-2 text-xs font-semibold text-[#58a6ff] hover:bg-[#0a84ff]/25"
                >
                  📚 教材目录大厅
                </Link>
                {isAdmin && (
                  <Link
                    href="/admin"
                    onClick={onClose}
                    className="rounded-lg border border-[#bf5af2]/40 bg-[#bf5af2]/15 px-3 py-2 text-xs font-semibold text-[#d392ff] hover:bg-[#bf5af2]/25"
                  >
                    ⚙️ 研究团队后台
                  </Link>
                )}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={submitting}
                className="rounded-lg border border-[#3a3a40] bg-[#26262b] px-3 py-2 text-xs text-[#ccc] hover:bg-[#333] cursor-pointer"
              >
                退出登录
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid grid-cols-2 rounded-xl bg-[#121215] p-1 border border-[#2c2c32]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className={`rounded-lg py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-[#0a84ff] text-white'
                    : 'text-[#888] hover:text-white'
                }`}
              >
                邮箱登录
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className={`rounded-lg py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  mode === 'register'
                    ? 'bg-[#0a84ff] text-white'
                    : 'text-[#888] hover:text-white'
                }`}
              >
                新教师注册
              </button>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-[#ff453a]/40 bg-[#ff453a]/12 px-3 py-2 text-xs text-[#ff6961]">
                {errorMsg}
              </div>
            )}
            {infoMsg && (
              <div className="rounded-lg border border-[#30d158]/40 bg-[#30d158]/12 px-3 py-2 text-xs text-[#30d158]">
                {infoMsg}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs text-[#aaa]">教师邮箱</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teacher@school.edu.cn"
                className="w-full rounded-lg border border-[#333] bg-[#121214] px-3 py-2 text-sm text-white outline-none focus:border-[#0a84ff]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#aaa]">登录密码（至少 6 位）</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入密码"
                className="w-full rounded-lg border border-[#333] bg-[#121214] px-3 py-2 text-sm text-white outline-none focus:border-[#0a84ff]"
              />
            </div>

            {mode === 'register' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs text-[#aaa]">教师称呼（选填）</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="如：王老师"
                    className="w-full rounded-lg border border-[#333] bg-[#121214] px-3 py-2 text-sm text-white outline-none focus:border-[#0a84ff]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#aaa]">所在学校（选填）</label>
                  <input
                    type="text"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder="如：实验小学"
                    className="w-full rounded-lg border border-[#333] bg-[#121214] px-3 py-2 text-sm text-white outline-none focus:border-[#0a84ff]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#0a84ff] py-2.5 text-sm font-bold text-white hover:bg-[#0070e0] disabled:opacity-50 cursor-pointer"
            >
              {submitting
                ? '处理中...'
                : mode === 'login'
                  ? '立即登录'
                  : '注册教师账号'}
            </button>

            <div className="flex items-center justify-between pt-1 text-[11px] text-[#777]">
              <span>研究团队维护曲库请前往管理台</span>
              <Link
                href="/admin"
                onClick={onClose}
                className="text-[#58a6ff] hover:underline"
              >
                进入 /admin →
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

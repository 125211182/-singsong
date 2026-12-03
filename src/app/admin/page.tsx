'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  DEFAULT_EDITION,
  G6A_PRESET_LESSONS,
  LESSON_TYPE_META,
  YUEJIAO_BOOKS,
  type LessonType,
  type SongStatus,
  type SongVoicePart,
  type TextbookSongDetail,
  type TextbookSongSummary,
  type VoiceMode,
} from '@/lib/textbook-catalog';
import { extractMelody, type MelodyPoint } from '@/lib/audio-analysis';

interface PartUploadState {
  id: string;
  label: string;
  voiceKey: string;
  voiceFileName?: string;
  demoKey?: string;
  demoFileName?: string;
  melodyData?: MelodyPoint[];
  duration?: number;
}

function MelodyMiniPreview({ melodyData }: { melodyData?: MelodyPoint[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0e0e11';
    ctx.fillRect(0, 0, w, h);

    if (!melodyData || melodyData.length === 0) {
      ctx.fillStyle = '#555';
      ctx.font = '11px sans-serif';
      ctx.fillText('上传干声后自动提取旋律曲线并质检', 12, h / 2 + 4);
      return;
    }

    const maxTime = melodyData[melodyData.length - 1].time || 1;
    let minMidi = 127;
    let maxMidi = 0;
    for (const p of melodyData) {
      if (p.midi < minMidi) minMidi = p.midi;
      if (p.midi > maxMidi) maxMidi = p.midi;
    }
    const padMin = Math.max(36, minMidi - 3);
    const padMax = Math.min(96, maxMidi + 3);
    const range = Math.max(12, padMax - padMin);

    ctx.strokeStyle = '#30d158';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    let prevT = -99;
    for (const p of melodyData) {
      const x = (p.time / maxTime) * (w - 12) + 6;
      const y = h - 8 - ((p.midi - padMin) / range) * (h - 16);
      if (p.time - prevT > 0.35) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      prevT = p.time;
    }
    ctx.stroke();
  }, [melodyData]);

  return (
    <canvas
      ref={canvasRef}
      width={360}
      height={64}
      className="mt-1.5 w-full rounded-lg border border-[#2c2c34]"
    />
  );
}

export default function AdminPage() {
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [passcodeConfigured, setPasscodeConfigured] = useState(true);
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [songs, setSongs] = useState<TextbookSongSummary[]>([]);
  const [dbReady, setDbReady] = useState(true);
  const [filterBook, setFilterBook] = useState('G6A');
  const [loadingList, setLoadingList] = useState(false);

  // 编辑表单状态
  const [editingId, setEditingId] = useState<string | null>(null);
  const [bookCode, setBookCode] = useState('G6A');
  const [unitNo, setUnitNo] = useState(1);
  const [unitName, setUnitName] = useState('追寻红色的印迹（七）');
  const [lessonOrder, setLessonOrder] = useState(1);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [lessonType, setLessonType] = useState<LessonType>('core_singing');
  const [voiceMode, setVoiceMode] = useState<VoiceMode>('unison');
  const [keySignature, setKeySignature] = useState('1=C');
  const [timeSignature, setTimeSignature] = useState('4/4');
  const [bpm, setBpm] = useState('');
  const [tolerance, setTolerance] = useState('');
  const [teachingTips, setTeachingTips] = useState('');
  const [isFreeSample, setIsFreeSample] = useState(false);
  const [offlineCreditCost, setOfflineCreditCost] = useState(5);
  const [status, setStatus] = useState<SongStatus>('published');

  const [accompanimentKey, setAccompanimentKey] = useState('');
  const [accompanimentName, setAccompanimentName] = useState('');
  const [demoKey, setDemoKey] = useState('');
  const [demoName, setDemoName] = useState('');
  const [scoreImages, setScoreImages] = useState<{ key: string; previewUrl?: string }[]>([]);
  const [parts, setParts] = useState<PartUploadState[]>([
    { id: 'main', label: '主旋律', voiceKey: '' },
  ]);

  const [busyText, setBusyText] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const checkAuth = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const res = await fetch('/api/auth/me');
      const json = await res.json();
      setIsAdmin(Boolean(json.isAdmin));
      setPasscodeConfigured(Boolean(json.adminPasscodeConfigured));
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  const loadSongList = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams({ includeDrafts: '1' });
      if (filterBook) params.set('bookCode', filterBook);
      const res = await fetch(`/api/songs?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        setDbReady(json.dbReady !== false);
        setSongs(json.songs || []);
      }
    } finally {
      setLoadingList(false);
    }
  }, [filterBook]);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    if (isAdmin) {
      loadSongList();
    }
  }, [isAdmin, loadSongList]);

  const handlePasscodeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch('/api/admin/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: passcode }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setAuthError(json.error || '登录失败');
      return;
    }
    setPasscode('');
    await checkAuth();
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setSubtitle('');
    setLessonType('core_singing');
    setVoiceMode('unison');
    setKeySignature('1=C');
    setTimeSignature('4/4');
    setBpm('');
    setTolerance('');
    setTeachingTips('');
    setIsFreeSample(false);
    setOfflineCreditCost(5);
    setStatus('published');
    setAccompanimentKey('');
    setAccompanimentName('');
    setDemoKey('');
    setDemoName('');
    setScoreImages([]);
    setParts([{ id: 'main', label: '主旋律', voiceKey: '' }]);
    setSaveMessage(null);
  };

  const applyVoiceMode = (mode: VoiceMode) => {
    setVoiceMode(mode);
    if (mode === 'two_part') {
      setParts((prev) => {
        const p1 = prev.find((p) => p.id === 'part1') || prev[0];
        const p2 = prev.find((p) => p.id === 'part2');
        return [
          {
            id: 'part1',
            label: '一声部',
            voiceKey: p1?.voiceKey || '',
            voiceFileName: p1?.voiceFileName,
            demoKey: p1?.demoKey,
            demoFileName: p1?.demoFileName,
            melodyData: p1?.melodyData,
            duration: p1?.duration,
          },
          {
            id: 'part2',
            label: '二声部',
            voiceKey: p2?.voiceKey || '',
            voiceFileName: p2?.voiceFileName,
            demoKey: p2?.demoKey,
            demoFileName: p2?.demoFileName,
            melodyData: p2?.melodyData,
            duration: p2?.duration,
          },
        ];
      });
    } else {
      setParts((prev) => {
        const first = prev[0];
        return [
          {
            id: 'main',
            label: '主旋律',
            voiceKey: first?.voiceKey || '',
            voiceFileName: first?.voiceFileName,
            demoKey: first?.demoKey,
            demoFileName: first?.demoFileName,
            melodyData: first?.melodyData,
            duration: first?.duration,
          },
        ];
      });
    }
  };

  const applyPresetLesson = (presetCode: string) => {
    const preset = G6A_PRESET_LESSONS.find((p) => p.code === presetCode);
    if (!preset) return;
    setEditingId(preset.code);
    setBookCode(preset.bookCode);
    setUnitNo(preset.unitNo);
    setUnitName(preset.unitName);
    setLessonOrder(preset.lessonOrder);
    setTitle(preset.title);
    setSubtitle(preset.subtitle || '');
    setLessonType(preset.lessonType);
    applyVoiceMode(preset.voiceMode);
    setIsFreeSample(Boolean(preset.isFreeSample));
    setSaveMessage(`已套用六上标准目录：${preset.title}（课本 PDF 第 ${preset.pdfPages.join(', ')} 页）`);
  };

  const uploadSingleFile = async (
    file: File,
    type: string
  ): Promise<{ key: string; url?: string } | null> => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('type', type);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const json = await res.json();
    if (!res.ok || !json.success || !json.key) {
      alert(`上传失败：${json.error || '未知错误'}`);
      return null;
    }
    return { key: json.key as string, url: json.url as string | undefined };
  };

  const handleUploadPartVoice = async (partIndex: number, file: File) => {
    setBusyText(`正在上传并自动提取「${parts[partIndex].label}」旋律曲线...`);
    try {
      // 1. 本地浏览器解码提取标准旋律线（与智声评主评测口径 100% 一致）
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const ab = await file.arrayBuffer();
      const buffer = await ctx.decodeAudioData(ab.slice(0));
      const melodyData = extractMelody(buffer);
      const duration = Math.round(buffer.duration * 10) / 10;
      await ctx.close().catch(() => undefined);

      // 2. 上传原始压缩音频（如 MP3）获取永久 key
      const uploaded = await uploadSingleFile(
        file,
        `textbook/${bookCode.toLowerCase()}/voice`
      );
      if (!uploaded) return;

      setParts((prev) =>
        prev.map((p, idx) =>
          idx === partIndex
            ? {
                ...p,
                voiceKey: uploaded.key,
                voiceFileName: file.name,
                melodyData,
                duration,
              }
            : p
        )
      );
    } catch (err) {
      console.error('Upload part voice error:', err);
      alert('音频解析或上传失败，请确认音频格式为标准 MP3 / WAV / M4A');
    } finally {
      setBusyText(null);
    }
  };

  const handleUploadPartDemo = async (partIndex: number, file: File) => {
    setBusyText(`正在上传「${parts[partIndex].label}」原声示范...`);
    try {
      const uploaded = await uploadSingleFile(
        file,
        `textbook/${bookCode.toLowerCase()}/part_demo`
      );
      if (!uploaded) return;
      setParts((prev) =>
        prev.map((p, idx) =>
          idx === partIndex
            ? { ...p, demoKey: uploaded.key, demoFileName: file.name }
            : p
        )
      );
    } finally {
      setBusyText(null);
    }
  };

  const handleUploadAccompaniment = async (file: File) => {
    setBusyText('正在上传伴奏音频...');
    try {
      const uploaded = await uploadSingleFile(
        file,
        `textbook/${bookCode.toLowerCase()}/acc`
      );
      if (!uploaded) return;
      setAccompanimentKey(uploaded.key);
      setAccompanimentName(file.name);
    } finally {
      setBusyText(null);
    }
  };

  const handleUploadDemo = async (file: File) => {
    setBusyText('正在上传完整原唱/合唱范听...');
    try {
      const uploaded = await uploadSingleFile(
        file,
        `textbook/${bookCode.toLowerCase()}/demo`
      );
      if (!uploaded) return;
      setDemoKey(uploaded.key);
      setDemoName(file.name);
    } finally {
      setBusyText(null);
    }
  };

  const handleUploadScores = async (files: FileList) => {
    setBusyText(`正在上传 ${files.length} 页乐谱图片...`);
    try {
      const added: { key: string; previewUrl?: string }[] = [];
      for (const file of Array.from(files)) {
        const uploaded = await uploadSingleFile(
          file,
          `textbook/${bookCode.toLowerCase()}/score`
        );
        if (uploaded) {
          added.push({ key: uploaded.key, previewUrl: uploaded.url });
        }
      }
      setScoreImages((prev) => [...prev, ...added]);
    } finally {
      setBusyText(null);
    }
  };

  const handleEditExisting = async (songId: string) => {
    setBusyText('正在读取曲目完整配置...');
    try {
      const res = await fetch(`/api/songs/${songId}`);
      const json = await res.json();
      if (!json.success || !json.data) {
        alert(json.error || '加载曲目失败');
        return;
      }
      const d = json.data as TextbookSongDetail;
      setEditingId(d.id);
      setBookCode(d.bookCode);
      setUnitNo(d.unitNo);
      setUnitName(d.unitName);
      setLessonOrder(d.lessonOrder);
      setTitle(d.title);
      setSubtitle(d.subtitle || '');
      setLessonType(d.lessonType);
      setVoiceMode(d.voiceMode);
      setKeySignature(d.keySignature || '');
      setTimeSignature(d.timeSignature || '');
      setBpm(d.bpm ? String(d.bpm) : '');
      setTolerance(d.tolerance ? String(d.tolerance) : '');
      setTeachingTips(d.teachingTips || '');
      setIsFreeSample(d.isFreeSample);
      setOfflineCreditCost(d.offlineCreditCost);
      setStatus(d.status);
      setAccompanimentKey(d.accompanimentKey || '');
      setAccompanimentName(d.accompanimentKey ? '已绑定伴奏' : '');
      setDemoKey(d.demoKey || '');
      setDemoName(d.demoKey ? '已绑定原唱范听' : '');
      setScoreImages(
        d.scoreImageKeys.map((k, idx) => ({
          key: k,
          previewUrl: d.scoreImageUrls[idx],
        }))
      );
      setParts(
        d.parts.length > 0
          ? d.parts.map((p: SongVoicePart) => ({
              id: p.id,
              label: p.label,
              voiceKey: p.voiceKey,
              voiceFileName: '已绑定干声',
              demoKey: p.demoKey,
              demoFileName: p.demoKey ? '已绑定分声部示范' : undefined,
              melodyData: p.melodyData,
              duration: p.duration,
            }))
          : [{ id: 'main', label: '主旋律', voiceKey: '' }]
      );
      setSaveMessage(`正在编辑：《${d.title}》`);
    } finally {
      setBusyText(null);
    }
  };

  const handleSaveSong = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveMessage(null);
    const validParts = parts.filter((p) => p.voiceKey.trim().length > 0);
    if (validParts.length === 0) {
      alert('请至少上传 1 条纯净干声轨');
      return;
    }
    if (voiceMode === 'two_part' && validParts.length < 2) {
      alert('二声部合唱曲目请分别上传「一声部干声」与「二声部干声」');
      return;
    }

    setBusyText('正在保存曲目并写入数据库...');
    try {
      const res = await fetch('/api/admin/songs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingId || undefined,
          edition: DEFAULT_EDITION,
          stage: '小学',
          bookCode,
          unitNo: Number(unitNo) || 1,
          unitName: unitName.trim() || `第${unitNo}单元`,
          lessonOrder: Number(lessonOrder) || 1,
          title: title.trim(),
          subtitle: subtitle.trim() || null,
          lessonType,
          voiceMode,
          keySignature: keySignature.trim() || null,
          timeSignature: timeSignature.trim() || null,
          bpm: bpm ? Number(bpm) : null,
          tolerance: tolerance ? Number(tolerance) : null,
          teachingTips: teachingTips.trim() || null,
          demoKey: demoKey || null,
          accompanimentKey: accompanimentKey || null,
          scoreImageKeys: scoreImages.map((s) => s.key),
          parts: validParts.map((p) => ({
            id: p.id,
            label: p.label,
            voiceKey: p.voiceKey,
            demoKey: p.demoKey || undefined,
            melodyData: p.melodyData,
            duration: p.duration,
          })),
          isFreeSample,
          offlineCreditCost: Number(offlineCreditCost) || 5,
          status,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        alert(json.error || '保存失败');
        return;
      }
      setEditingId(json.data.id);
      setSaveMessage(`✅ 已成功保存《${json.data.title}》（ID: ${json.data.id}）`);
      await loadSongList();
    } finally {
      setBusyText(null);
    }
  };

  const handleToggleStatus = async (song: TextbookSongSummary) => {
    const next: SongStatus = song.status === 'published' ? 'draft' : 'published';
    const res = await fetch(`/api/admin/songs/${song.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: next }),
    });
    if (res.ok) {
      await loadSongList();
    }
  };

  const handleDeleteSong = async (song: TextbookSongSummary) => {
    if (!confirm(`确定删除教材曲目《${song.title}》吗？`)) return;
    const res = await fetch(`/api/admin/songs/${song.id}`, { method: 'DELETE' });
    if (res.ok) {
      if (editingId === song.id) resetForm();
      await loadSongList();
    }
  };

  if (checkingAuth) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#121214] text-sm text-[#888]">
        正在验证研究团队权限...
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#121214] p-4 text-[#e0e0e0]">
        <div className="w-full max-w-[440px] rounded-2xl border border-[#333] bg-[#1a1a1f] p-6 shadow-2xl">
          <h1 className="text-lg font-extrabold text-white">⚙️ 智声评 · 研究团队教材管理后台</h1>
          <p className="mt-1 text-xs text-[#888] leading-relaxed">
            仅限研究团队使用，支持曲目可视化入库、二声部多轨绑定、自动旋律曲线质检与上下架管理。
          </p>

          {!passcodeConfigured && (
            <div className="mt-4 rounded-xl border border-[#ffd60a]/35 bg-[#ffd60a]/10 p-3 text-xs text-[#ffd60a] leading-relaxed">
              💡 尚未检测到 <code className="rounded bg-black/40 px-1">ADMIN_PASSWORD</code> 环境变量。
              请在扣子部署环境变量中配置 <code className="rounded bg-black/40 px-1">ADMIN_PASSWORD</code>（研究团队口令）或{' '}
              <code className="rounded bg-black/40 px-1">ADMIN_EMAILS</code>（管理员邮箱白名单）后即可登录。
            </div>
          )}

          {authError && (
            <div className="mt-3 rounded-lg border border-[#ff453a]/40 bg-[#ff453a]/12 px-3 py-2 text-xs text-[#ff6961]">
              {authError}
            </div>
          )}

          <form onSubmit={handlePasscodeLogin} className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs text-[#aaa]">研究团队管理口令</label>
              <input
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="输入环境变量 ADMIN_PASSWORD 对应的口令"
                className="w-full rounded-lg border border-[#333] bg-[#121215] px-3 py-2 text-sm text-white outline-none focus:border-[#0a84ff]"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-[#0a84ff] py-2.5 text-sm font-bold text-white hover:bg-[#0070e0] cursor-pointer"
            >
              进入管理后台
            </button>
          </form>

          <div className="mt-4 flex items-center justify-between text-xs text-[#777]">
            <Link href="/library" className="text-[#58a6ff] hover:underline">
              ← 返回教材目录大厅
            </Link>
            <Link href="/" className="hover:text-white">
              返回评测主页
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-y-auto bg-[#121214] text-[#e0e0e0]">
      {busyText && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 backdrop-blur-xs">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#333] border-t-[#0a84ff]" />
          <div className="mt-4 text-sm font-bold text-white">{busyText}</div>
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-[#2a2a30] bg-[#16161a]/95 px-5 py-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-base font-extrabold text-white">⚙️ 智声评 · 研究团队教材入库台</span>
            <span className="rounded bg-[#bf5af2]/20 px-2 py-0.5 text-[11px] font-semibold text-[#d896ff]">
              粤教花城版 1–6 年级
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/library"
              className="rounded-lg border border-[#35353d] bg-[#222228] px-3 py-1.5 text-xs font-semibold text-[#ddd] hover:border-[#0a84ff]"
            >
              📚 前台目录大厅
            </Link>
            <Link
              href="/"
              className="rounded-lg border border-[#35353d] bg-[#222228] px-3 py-1.5 text-xs font-semibold text-[#ddd] hover:border-[#0a84ff]"
            >
              🎹 评测工作台
            </Link>
            <button
              type="button"
              onClick={async () => {
                await fetch('/api/admin/auth', { method: 'DELETE' });
                await checkAuth();
              }}
              className="rounded-lg border border-[#3a3a42] bg-[#26262c] px-3 py-1.5 text-xs text-[#aaa] hover:text-white cursor-pointer"
            >
              退出管理
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1440px] grid-cols-1 gap-5 p-5 lg:grid-cols-[380px_1fr]">
        {/* 左栏：已入库曲目清单 */}
        <section className="flex flex-col rounded-2xl border border-[#2c2c34] bg-[#18181d] p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-white">已入库曲目</h2>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg bg-[#0a84ff] px-2.5 py-1 text-xs font-bold text-white hover:bg-[#0070e0] cursor-pointer"
            >
              + 新建曲目
            </button>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <select
              value={filterBook}
              onChange={(e) => setFilterBook(e.target.value)}
              className="flex-1 rounded-lg border border-[#333] bg-[#121215] px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">全部册次</option>
              {YUEJIAO_BOOKS.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.code} · {b.label}（{b.versionTag}）
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={loadSongList}
              className="rounded-lg border border-[#333] bg-[#222228] px-2.5 py-1.5 text-xs text-[#ccc] hover:text-white cursor-pointer"
            >
              刷新
            </button>
          </div>

          {!dbReady && (
            <div className="mt-3 rounded-xl border border-[#ffd60a]/35 bg-[#ffd60a]/10 p-3 text-xs text-[#ffd60a]">
              尚未在 Supabase 执行建表脚本 <code className="rounded bg-black/40 px-1">supabase/migrations/20261203_textbook_library.sql</code>。
            </div>
          )}

          <div className="mt-3 flex-1 space-y-2 overflow-y-auto max-h-[72vh]">
            {loadingList ? (
              <div className="py-10 text-center text-xs text-[#777]">加载中...</div>
            ) : songs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#333] py-10 text-center text-xs text-[#666]">
                当前筛选下暂无曲目，请在右侧录入上架
              </div>
            ) : (
              songs.map((s) => (
                <div
                  key={s.id}
                  className={`rounded-xl border p-3 ${
                    editingId === s.id
                      ? 'border-[#0a84ff] bg-[#0a84ff]/10'
                      : 'border-[#2c2c34] bg-[#1e1e24]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white truncate">
                          《{s.title}》
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            s.status === 'published'
                              ? 'bg-[#30d158]/20 text-[#30d158]'
                              : 'bg-[#ffd60a]/20 text-[#ffd60a]'
                          }`}
                        >
                          {s.status === 'published' ? '已上架' : '草稿'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#888]">
                        {s.bookCode} · 第{s.unitNo}单元 {s.unitName} ·{' '}
                        {s.voiceMode === 'two_part' ? '二声部' : '齐唱'}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => handleEditExisting(s.id)}
                      className="rounded bg-[#2a2a32] px-2 py-0.5 text-[#ddd] hover:bg-[#3a3a45] cursor-pointer"
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(s)}
                      className="rounded bg-[#2a2a32] px-2 py-0.5 text-[#58a6ff] hover:bg-[#3a3a45] cursor-pointer"
                    >
                      {s.status === 'published' ? '下架' : '发布'}
                    </button>
                    <Link
                      href={`/?song=${encodeURIComponent(s.id)}`}
                      target="_blank"
                      className="rounded bg-[#2a2a32] px-2 py-0.5 text-[#30d158] hover:bg-[#3a3a45]"
                    >
                      试测 ↗
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleDeleteSong(s)}
                      className="ml-auto rounded px-2 py-0.5 text-[#ff6961] hover:bg-[#ff453a]/15 cursor-pointer"
                    >
                      删除
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* 右栏：单首曲目可视化入库表单 */}
        <section className="rounded-2xl border border-[#2c2c34] bg-[#18181d] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2b2b33] pb-3">
            <div>
              <h2 className="text-base font-extrabold text-white">
                {editingId ? `✏️ 编辑曲目（${editingId}）` : '🎵 新增教材歌唱课项目'}
              </h2>
              <p className="mt-0.5 text-[11px] text-[#888]">
                所有音谱文件均以永久 Key 存入对象存储（永不过期），干声在浏览器端自动提取标准旋律线并随曲目入库。
              </p>
            </div>

            {/* 六上标准目录快捷套用 */}
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) applyPresetLesson(e.target.value);
              }}
              className="rounded-lg border border-[#30d158]/40 bg-[#30d158]/10 px-3 py-1.5 text-xs font-semibold text-[#30d158] outline-none"
            >
              <option value="">⚡ 一键填充：六上 19 首标准目录</option>
              {G6A_PRESET_LESSONS.map((p) => (
                <option key={p.code} value={p.code} className="bg-[#18181d] text-white">
                  {p.code.toUpperCase()} · 第{p.unitNo}单元《{p.title}》
                  {p.voiceMode === 'two_part' ? ' [二声部]' : ''}
                </option>
              ))}
            </select>
          </div>

          {saveMessage && (
            <div className="mt-3 rounded-lg border border-[#30d158]/40 bg-[#30d158]/12 px-3 py-2 text-xs text-[#30d158]">
              {saveMessage}
            </div>
          )}

          <form onSubmit={handleSaveSong} className="mt-4 space-y-5">
            {/* 基本目录元数据 */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs text-[#aaa]">所属册次</label>
                <select
                  value={bookCode}
                  onChange={(e) => setBookCode(e.target.value)}
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                >
                  {YUEJIAO_BOOKS.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.code} · {b.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#aaa]">单元序号</label>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={unitNo}
                  onChange={(e) => setUnitNo(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-[#aaa]">单元名称</label>
                <input
                  type="text"
                  required
                  value={unitName}
                  onChange={(e) => setUnitName(e.target.value)}
                  placeholder="如：合唱的魅力（五）"
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-[#aaa]">曲目名称（必填）</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="如：海鸥"
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#aaa]">副标题/版本说明</label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="如：二声部合唱"
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#aaa]">单元内课序</label>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={lessonOrder}
                  onChange={(e) => setLessonOrder(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-[#aaa]">课型标签</label>
                <select
                  value={lessonType}
                  onChange={(e) => setLessonType(e.target.value as LessonType)}
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                >
                  {(Object.keys(LESSON_TYPE_META) as LessonType[]).map((k) => (
                    <option key={k} value={k}>
                      {LESSON_TYPE_META[k].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#aaa]">声部形态</label>
                <select
                  value={voiceMode}
                  onChange={(e) => applyVoiceMode(e.target.value as VoiceMode)}
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                >
                  <option value="unison">🎤 齐唱（单声部）</option>
                  <option value="two_part">👥 二声部合唱 / 轮唱（1+2声部）</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#aaa]">调号（如 1=G）</label>
                <input
                  type="text"
                  value={keySignature}
                  onChange={(e) => setKeySignature(e.target.value)}
                  placeholder="1=C"
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#aaa]">拍号（如 2/4）</label>
                <input
                  type="text"
                  value={timeSignature}
                  onChange={(e) => setTimeSignature(e.target.value)}
                  placeholder="4/4"
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                />
              </div>
            </div>

            {/* 伴奏 + 完整原唱 + 多页乐谱 */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded-xl border border-[#2d2d36] bg-[#131317] p-3">
                <div className="text-xs font-bold text-[#30d158]">🎼 伴奏音频（MP3）</div>
                <p className="mt-0.5 text-[10px] text-[#777]">课堂评测与试听的背景伴奏</p>
                <input
                  type="file"
                  accept="audio/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadAccompaniment(f);
                  }}
                  className="mt-2 w-full text-[11px] text-[#aaa]"
                />
                {accompanimentKey && (
                  <div className="mt-1.5 truncate text-[10px] text-[#30d158]">
                    ✅ {accompanimentName || accompanimentKey}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#2d2d36] bg-[#131317] p-3">
                <div className="text-xs font-bold text-[#58a6ff]">🎧 完整原唱 / 合唱范听</div>
                <p className="mt-0.5 text-[10px] text-[#777]">课前范听教唱（可选）</p>
                <input
                  type="file"
                  accept="audio/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadDemo(f);
                  }}
                  className="mt-2 w-full text-[11px] text-[#aaa]"
                />
                {demoKey && (
                  <div className="mt-1.5 truncate text-[10px] text-[#58a6ff]">
                    ✅ {demoName || demoKey}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#2d2d36] bg-[#131317] p-3">
                <div className="text-xs font-bold text-[#ffd60a]">
                  📄 简谱图片（支持一次多选多页）
                </div>
                <p className="mt-0.5 text-[10px] text-[#777]">已上传 {scoreImages.length} 页</p>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      handleUploadScores(e.target.files);
                    }
                  }}
                  className="mt-2 w-full text-[11px] text-[#aaa]"
                />
                {scoreImages.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {scoreImages.map((img, idx) => (
                      <div
                        key={img.key}
                        className="flex items-center gap-1 rounded bg-[#24242b] px-2 py-0.5 text-[10px] text-[#ddd]"
                      >
                        <span>第{idx + 1}页</span>
                        <button
                          type="button"
                          onClick={() =>
                            setScoreImages((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-[#ff6961] cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* 声部干声轨 + 自动旋律曲线质检 */}
            <div className="space-y-3">
              <div className="text-xs font-bold text-white">
                🗣️ 声部纯净干声轨与自动旋律质检（{voiceMode === 'two_part' ? '二声部：需分别上传 1/2 声部' : '齐唱：上传主旋律干声'}）
              </div>
              <div
                className={`grid gap-3 ${
                  voiceMode === 'two_part' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {parts.map((part, idx) => (
                  <div
                    key={part.id}
                    className="rounded-xl border border-[#30303a] bg-[#131318] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">
                        {part.label}（{part.id}）
                      </span>
                      {part.melodyData && part.melodyData.length > 0 && (
                        <span className="rounded bg-[#30d158]/15 px-2 py-0.5 text-[10px] text-[#30d158]">
                          已提取 {part.melodyData.length} 个音高点 · {part.duration || 0}s
                        </span>
                      )}
                    </div>

                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="block text-[10px] text-[#999]">
                          纯净干声（必填 · AI评分基准）
                        </label>
                        <input
                          type="file"
                          accept="audio/*"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadPartVoice(idx, f);
                          }}
                          className="mt-1 w-full text-[11px] text-[#bbb]"
                        />
                        {part.voiceKey && (
                          <div className="mt-1 truncate text-[10px] text-[#30d158]">
                            ✅ {part.voiceFileName || part.voiceKey}
                          </div>
                        )}
                      </div>

                      {voiceMode === 'two_part' && (
                        <div>
                          <label className="block text-[10px] text-[#999]">
                            该声部原唱示范（可选 · 试听/陪唱用）
                          </label>
                          <input
                            type="file"
                            accept="audio/*"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleUploadPartDemo(idx, f);
                            }}
                            className="mt-1 w-full text-[11px] text-[#bbb]"
                          />
                          {part.demoKey && (
                            <div className="mt-1 truncate text-[10px] text-[#58a6ff]">
                              ✅ {part.demoFileName || part.demoKey}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <MelodyMiniPreview melodyData={part.melodyData} />
                  </div>
                ))}
              </div>
            </div>

            {/* 教学提示 + 商业权益属性 */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-[#aaa]">
                  教学重难点提示（展示在曲库卡片与课堂顶栏）
                </label>
                <input
                  type="text"
                  value={teachingTips}
                  onChange={(e) => setTeachingTips(e.target.value)}
                  placeholder="如：注意附点节奏与第 2 乐句二声部音准保持"
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#aaa]">单曲容差覆盖（可选，默认 1.8）</label>
                <input
                  type="number"
                  step={0.1}
                  min={0.8}
                  max={3.5}
                  value={tolerance}
                  onChange={(e) => setTolerance(e.target.value)}
                  placeholder="留空用默认 1.8"
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#aaa]">离线买断所需声点</label>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={offlineCreditCost}
                  onChange={(e) => setOfflineCreditCost(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#333] bg-[#121215] px-2.5 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2b2b33] pt-4">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer text-[#ffd60a]">
                  <input
                    type="checkbox"
                    checked={isFreeSample}
                    onChange={(e) => setIsFreeSample(e.target.checked)}
                  />
                  <span>⭐ 设为本册免费体验样板课</span>
                </label>

                <label className="flex items-center gap-2 text-[#ccc]">
                  <span>发布状态：</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as SongStatus)}
                    className="rounded border border-[#333] bg-[#121215] px-2 py-1 text-xs text-white"
                  >
                    <option value="published">立即上架（老师可见）</option>
                    <option value="draft">保存草稿（仅团队可见）</option>
                  </select>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-xl border border-[#3a3a42] bg-[#24242b] px-4 py-2.5 text-xs font-semibold text-[#ccc] hover:text-white cursor-pointer"
                >
                  清空重置
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#30d158] px-6 py-2.5 text-xs font-extrabold text-black hover:bg-[#28b94c] cursor-pointer"
                >
                  💾 保存到教材曲库
                </button>
              </div>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}

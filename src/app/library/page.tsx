'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import AuthModal from '@/components/AuthModal';
import {
  LESSON_TYPE_META,
  YUEJIAO_BOOKS,
  type LessonType,
  type TextbookSongDetail,
  type TextbookSongSummary,
  type UserProfileSummary,
} from '@/lib/textbook-catalog';
import { extractMelody } from '@/lib/audio-analysis';
import {
  generateOfflineHtmlPackage,
  triggerHtmlDownload,
} from '@/lib/offline-html-exporter';

export default function LibraryPage() {
  const [selectedBook, setSelectedBook] = useState('G6A');
  const [lessonType, setLessonType] = useState<string>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [dbReady, setDbReady] = useState(true);
  const [songs, setSongs] = useState<TextbookSongSummary[]>([]);
  const [bookCounts, setBookCounts] = useState<Record<string, number>>({});
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState('');

  const [user, setUser] = useState<UserProfileSummary | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((j) => {
        if (j.success) {
          setUser(j.user || null);
          setIsAdmin(Boolean(j.isAdmin));
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadSongs = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (selectedBook) params.set('bookCode', selectedBook);
        if (lessonType) params.set('lessonType', lessonType);
        if (search.trim()) params.set('q', search.trim());
        const res = await fetch(`/api/songs?${params.toString()}`);
        const json = await res.json();
        if (!cancelled && json.success) {
          setDbReady(json.dbReady !== false);
          setSongs(json.songs || []);
          setBookCounts(json.bookCounts || {});
        }
      } catch (err) {
        console.error('Load library failed:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadSongs();
    return () => {
      cancelled = true;
    };
  }, [selectedBook, lessonType, search]);

  const currentBook = useMemo(
    () => YUEJIAO_BOOKS.find((b) => b.code === selectedBook) || YUEJIAO_BOOKS[10],
    [selectedBook]
  );

  const totalPublished = useMemo(
    () => Object.values(bookCounts).reduce((a, b) => a + b, 0),
    [bookCounts]
  );

  const groupedUnits = useMemo(() => {
    const map = new Map<string, { unitNo: number; unitName: string; items: TextbookSongSummary[] }>();
    for (const song of songs) {
      const key = `${song.unitNo}_${song.unitName}`;
      if (!map.has(key)) {
        map.set(key, { unitNo: song.unitNo, unitName: song.unitName, items: [] });
      }
      map.get(key)!.items.push(song);
    }
    return Array.from(map.values()).sort((a, b) => a.unitNo - b.unitNo);
  }, [songs]);

  // 直接从目录大厅一键打包导出某课离线 HTML
  const handleQuickExportOffline = async (song: TextbookSongSummary) => {
    setExportingId(song.id);
    setExportStatus('正在获取曲目资源...');
    try {
      const res = await fetch(`/api/songs/${song.id}`);
      const json = await res.json();
      if (!json.success || !json.data) {
        alert(json.error || '无法读取曲目资源');
        return;
      }
      const detail = json.data as TextbookSongDetail;
      const primaryPart = detail.parts[0];
      if (!primaryPart?.voiceUrl) {
        alert('该曲目尚未绑定干声轨，暂无法导出离线包');
        return;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();

      setExportStatus('正在下载并解析干声...');
      const refResp = await fetch(primaryPart.voiceUrl);
      const refBlob = await refResp.blob();
      const refBuffer = await ctx.decodeAudioData((await refBlob.arrayBuffer()).slice(0));
      const melodyData =
        primaryPart.melodyData && primaryPart.melodyData.length > 0
          ? primaryPart.melodyData
          : extractMelody(refBuffer);

      let accBuffer: AudioBuffer | null = null;
      let accBlob: Blob | null = null;
      if (detail.accompanimentUrl) {
        setExportStatus('正在下载伴奏...');
        const accResp = await fetch(detail.accompanimentUrl);
        accBlob = await accResp.blob();
        accBuffer = await ctx.decodeAudioData((await accBlob.arrayBuffer()).slice(0));
      }

      let scoreImageDataUrl: string | null = null;
      if (detail.scoreImageUrls[0]) {
        setExportStatus('正在打包乐谱...');
        const imgResp = await fetch(detail.scoreImageUrls[0]);
        const imgBlob = await imgResp.blob();
        scoreImageDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('读取乐谱失败'));
          reader.readAsDataURL(imgBlob);
        });
      }

      const pkg = await generateOfflineHtmlPackage({
        songTitle: `${detail.bookCode}-${detail.title}`,
        refBuffer,
        refFile: refBlob,
        accBuffer,
        accFile: accBlob,
        scoreImage: scoreImageDataUrl,
        melodyData,
        onProgress: (text) => setExportStatus(text),
      });

      triggerHtmlDownload(pkg.html, pkg.fileName);
      await ctx.close().catch(() => undefined);
    } catch (err) {
      console.error('Quick export offline HTML failed:', err);
      alert('导出离线 HTML 失败，请进入课堂评测页后重试');
    } finally {
      setExportingId(null);
      setExportStatus('');
    }
  };

  return (
    <div className="h-screen overflow-y-auto bg-[#121214] text-[#e0e0e0]">
      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        user={user}
        isAdmin={isAdmin}
        onAuthChange={(u, adm) => {
          setUser(u);
          setIsAdmin(adm);
        }}
      />

      {exportingId && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 backdrop-blur-xs">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#333] border-t-[#30d158]" />
          <div className="mt-4 text-sm font-bold text-white">{exportStatus || '正在打包离线 HTML...'}</div>
        </div>
      )}

      {/* 顶部导航 */}
      <header className="sticky top-0 z-30 border-b border-[#2a2a30] bg-[#161619]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2 text-base font-extrabold text-white">
              <span>🎹 智声评</span>
              <span className="rounded-md bg-[#0a84ff]/20 px-2 py-0.5 text-[11px] font-bold text-[#58a6ff]">
                教材歌唱评分项目库
              </span>
            </Link>
            <span className="hidden md:inline-block text-xs text-[#666]">
              新课标 · 粤教花城版小学音乐 1–6 年级 · 已上线 {totalPublished} 首
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="rounded-lg border border-[#35353d] bg-[#222228] px-3 py-1.5 text-xs font-semibold text-[#ddd] hover:border-[#0a84ff] hover:text-white"
            >
              🎙️ 自由上传评测台
            </Link>
            <Link
              href="/admin"
              className="rounded-lg border border-[#bf5af2]/40 bg-[#bf5af2]/12 px-3 py-1.5 text-xs font-semibold text-[#d896ff] hover:bg-[#bf5af2]/22"
            >
              ⚙️ 研究团队管理后台
            </Link>
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="rounded-lg border border-[#0a84ff]/40 bg-[#0a84ff]/15 px-3 py-1.5 text-xs font-semibold text-[#58a6ff] hover:bg-[#0a84ff]/25 cursor-pointer"
            >
              {user ? `👤 ${user.displayName || user.email.split('@')[0]}` : '📧 教师邮箱登录'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1360px] px-5 py-6 space-y-6">
        {/* 第一/二级目录：版本与 12 册全景选择 */}
        <section className="rounded-2xl border border-[#2c2c32] bg-[#18181c] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-extrabold text-white">
                📚 粤教花城版小学音乐（新课标 1–6 年级）
              </h1>
              <p className="mt-0.5 text-xs text-[#888]">
                共规划 12 册：9 册现行新版陆续上架（<strong className="text-[#30d158]">六年级上册</strong> 为 1 号标杆样板册），4/5/6 下册待下学期新版发布后自动追更。
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="rounded-full border border-[#30d158]/30 bg-[#30d158]/10 px-2.5 py-1 text-[#30d158]">
                ● 9 册新版现行
              </span>
              <span className="rounded-full border border-[#555]/40 bg-[#25252a] px-2.5 py-1 text-[#888]">
                ⏳ 3 册下学期更新
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {YUEJIAO_BOOKS.map((book) => {
              const active = selectedBook === book.code;
              const upcoming = book.availability === 'upcoming';
              const cnt = bookCounts[book.code] || 0;
              return (
                <button
                  key={book.code}
                  type="button"
                  onClick={() => setSelectedBook(book.code)}
                  className={`flex flex-col items-start rounded-xl border p-3 text-left transition-all cursor-pointer ${
                    active
                      ? 'border-[#0a84ff] bg-[#0a84ff]/15 shadow-[0_0_0_1px_rgba(10,132,255,0.4)]'
                      : upcoming
                        ? 'border-[#27272d] bg-[#141418] opacity-65 hover:opacity-90'
                        : 'border-[#2f2f36] bg-[#1e1e23] hover:border-[#4b4b55]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="text-sm font-bold text-white">{book.label}</span>
                    {book.isPilot && (
                      <span className="rounded bg-[#30d158]/20 px-1.5 py-0.5 text-[9px] font-bold text-[#30d158]">
                        样板
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex w-full items-center justify-between text-[11px]">
                    <span className={upcoming ? 'text-[#777]' : 'text-[#9aa0a6]'}>
                      {book.versionTag}
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        cnt > 0 ? 'text-[#58a6ff]' : 'text-[#555]'
                      }`}
                    >
                      {upcoming ? '⏳' : `${cnt}首`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 第三级：本册工具栏（搜索 + 课型筛选） */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2c2c32] bg-[#18181c] px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLessonType('')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                lessonType === ''
                  ? 'bg-[#0a84ff] text-white'
                  : 'bg-[#232329] text-[#aaa] hover:text-white'
              }`}
            >
              全部课型
            </button>
            {(Object.keys(LESSON_TYPE_META) as LessonType[]).map((key) => {
              const meta = LESSON_TYPE_META[key];
              const active = lessonType === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLessonType(active ? '' : key)}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
                  style={{
                    color: active ? '#000' : meta.color,
                    background: active ? meta.color : meta.bg,
                    border: `1px solid ${meta.border}`,
                  }}
                >
                  {meta.label}
                </button>
              );
            })}
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`在${currentBook.label}中搜索歌名、单元...`}
              className="w-full sm:w-[260px] rounded-lg border border-[#333] bg-[#121215] px-3 py-1.5 text-xs text-white outline-none focus:border-[#0a84ff]"
            />
          </div>
        </section>

        {/* 第四级：单元与曲目卡片网格 */}
        {currentBook.availability === 'upcoming' ? (
          <div className="rounded-2xl border border-dashed border-[#3a3a42] bg-[#18181c] p-12 text-center">
            <div className="text-4xl">⏳</div>
            <h2 className="mt-3 text-lg font-bold text-white">
              {currentBook.label} · 新课标教材下学期同步更新
            </h2>
            <p className="mx-auto mt-2 max-w-[520px] text-xs leading-relaxed text-[#888]">
              粤教花城版 4、5、6 年级下册新版教材尚未正式发行。目录已提前占位，待新教材下学期到位后，研究团队将第一时间完成全册干声分离、乐谱加工与入库上线。
            </p>
          </div>
        ) : !dbReady ? (
          <div className="rounded-2xl border border-[#ffd60a]/35 bg-[#ffd60a]/10 p-6 text-sm text-[#ffd60a]">
            <div className="font-bold">⚠️ 教材曲库数据库尚未初始化</div>
            <p className="mt-2 text-xs text-[#e5e5e5] leading-relaxed">
              请在 Supabase 控制台 SQL Editor 执行本仓库的建表脚本{' '}
              <code className="rounded bg-black/50 px-1.5 py-0.5">
                supabase/migrations/20261203_textbook_library.sql
              </code>
              ，建表完成后即可前往 <Link href="/admin" className="underline font-bold">/admin</Link> 上架六年级上册曲目。
            </p>
          </div>
        ) : loading ? (
          <div className="py-20 text-center text-sm text-[#888]">正在加载{currentBook.label}目录...</div>
        ) : groupedUnits.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#333] bg-[#18181c] p-12 text-center">
            <div className="text-3xl">🎼</div>
            <h2 className="mt-3 text-base font-bold text-white">
              {currentBook.label} 暂未上架匹配歌唱课
            </h2>
            <p className="mt-1.5 text-xs text-[#888]">
              研究团队可以前往管理后台一键套用标准目录模板上传干声、伴奏与多页乐谱。
            </p>
            <div className="mt-4 flex items-center justify-center gap-3">
              <Link
                href="/admin"
                className="rounded-xl bg-[#0a84ff] px-4 py-2 text-xs font-bold text-white hover:bg-[#0070e0]"
              >
                ⚙️ 前往研究团队后台上架
              </Link>
              <Link
                href="/"
                className="rounded-xl border border-[#3a3a42] bg-[#222227] px-4 py-2 text-xs font-semibold text-[#ccc] hover:text-white"
              >
                返回自由上传模式
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {groupedUnits.map((unit) => (
              <section key={`${unit.unitNo}_${unit.unitName}`} className="space-y-3">
                <div className="flex items-center gap-2.5 border-b border-[#27272e] pb-2">
                  <span className="rounded-md bg-[#0a84ff]/20 px-2 py-0.5 text-xs font-bold text-[#58a6ff]">
                    {unit.unitNo <= 7 ? `第 ${unit.unitNo} 单元` : '拓展板块'}
                  </span>
                  <h2 className="text-base font-bold text-white">{unit.unitName}</h2>
                  <span className="text-xs text-[#666]">共 {unit.items.length} 首</span>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {unit.items.map((song) => {
                    const typeMeta =
                      LESSON_TYPE_META[song.lessonType] || LESSON_TYPE_META.core_singing;
                    return (
                      <div
                        key={song.id}
                        className="flex flex-col justify-between rounded-2xl border border-[#2d2d35] bg-[#1a1a1f] p-4 transition-all hover:border-[#0a84ff]/70"
                      >
                        <div>
                          <div className="flex gap-3">
                            {/* 乐谱封面缩略图 */}
                            <div className="h-[84px] w-[66px] shrink-0 overflow-hidden rounded-lg border border-[#303038] bg-[#121215] flex items-center justify-center">
                              {song.coverUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={song.coverUrl}
                                  alt={song.title}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <span className="text-2xl opacity-60">🎼</span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h3 className="text-base font-extrabold text-white truncate">
                                  《{song.title}》
                                </h3>
                                {song.isFreeSample && (
                                  <span className="rounded bg-[#ffd60a]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#ffd60a]">
                                    ⭐ 免费样板
                                  </span>
                                )}
                              </div>
                              {song.subtitle && (
                                <p className="mt-0.5 text-xs text-[#888] truncate">
                                  {song.subtitle}
                                </p>
                              )}

                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    color: typeMeta.color,
                                    background: typeMeta.bg,
                                    border: `1px solid ${typeMeta.border}`,
                                  }}
                                >
                                  {typeMeta.label}
                                </span>
                                <span className="rounded bg-[#26262e] px-1.5 py-0.5 text-[10px] text-[#ccc]">
                                  {song.voiceMode === 'two_part'
                                    ? '👥 二声部（1+2）'
                                    : '🎤 齐唱'}
                                </span>
                                {song.keySignature && (
                                  <span className="rounded bg-[#26262e] px-1.5 py-0.5 text-[10px] text-[#999]">
                                    {song.keySignature}
                                  </span>
                                )}
                                {song.timeSignature && (
                                  <span className="rounded bg-[#26262e] px-1.5 py-0.5 text-[10px] text-[#999]">
                                    {song.timeSignature}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* 素材齐备度与教学提示 */}
                          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-[#888]">
                            <span>🗣️ {song.partCount}轨干声</span>
                            {song.hasAccompaniment && <span>🎼 伴奏</span>}
                            {song.hasDemo && <span>🎧 原唱范听</span>}
                            {song.scorePageCount > 0 && <span>📄 {song.scorePageCount}页简谱</span>}
                            {song.playCount > 0 && (
                              <span className="ml-auto text-[10px] text-[#666]">
                                已用 {song.playCount} 次
                              </span>
                            )}
                          </div>

                          {song.teachingTips && (
                            <p className="mt-2 line-clamp-2 rounded-lg bg-[#141418] px-2.5 py-1.5 text-[11px] text-[#999]">
                              💡 {song.teachingTips}
                            </p>
                          )}
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[#282830] pt-3">
                          <Link
                            href={`/?song=${encodeURIComponent(song.id)}`}
                            className="flex items-center justify-center rounded-xl bg-[#0a84ff] py-2 text-xs font-bold text-white hover:bg-[#0070e0]"
                          >
                            ▶ 进入课堂评测
                          </Link>
                          <button
                            type="button"
                            disabled={exportingId !== null}
                            onClick={() => handleQuickExportOffline(song)}
                            className="rounded-xl border border-[#30d158]/40 bg-[#30d158]/12 py-2 text-xs font-bold text-[#30d158] hover:bg-[#30d158]/22 disabled:opacity-40 cursor-pointer"
                          >
                            📦 导出离线 HTML
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  LESSON_TYPE_META,
  YUEJIAO_BOOKS,
  type LessonType,
  type TextbookSongSummary,
} from '@/lib/textbook-catalog';

interface LibraryDrawerProps {
  open: boolean;
  onClose: () => void;
  activeSongId?: string | null;
  onSelectSong: (songId: string) => void;
}

export default function LibraryDrawer({
  open,
  onClose,
  activeSongId,
  onSelectSong,
}: LibraryDrawerProps) {
  const [selectedBook, setSelectedBook] = useState('G6A');
  const [lessonType, setLessonType] = useState<string>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [dbReady, setDbReady] = useState(true);
  const [songs, setSongs] = useState<TextbookSongSummary[]>([]);
  const [bookCounts, setBookCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = async () => {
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
        console.error('LibraryDrawer load error:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [open, selectedBook, lessonType, search]);

  const currentBookMeta = useMemo(
    () => YUEJIAO_BOOKS.find((b) => b.code === selectedBook),
    [selectedBook]
  );

  const groupedByUnit = useMemo(() => {
    const map = new Map<string, { unitNo: number; unitName: string; items: TextbookSongSummary[] }>();
    for (const s of songs) {
      const key = `${s.unitNo}_${s.unitName}`;
      if (!map.has(key)) {
        map.set(key, { unitNo: s.unitNo, unitName: s.unitName, items: [] });
      }
      map.get(key)!.items.push(s);
    }
    return Array.from(map.values()).sort((a, b) => a.unitNo - b.unitNo);
  }, [songs]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-[540px] flex-col border-l border-[#333] bg-[#161619] text-[#e0e0e0] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="flex items-center justify-between border-b border-[#2d2d32] bg-[#1c1c20] px-4 py-3.5">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <span>📚 粤教花城版教材曲库</span>
              <span className="rounded bg-[#0a84ff]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#58a6ff]">
                小学 1–6 年级
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-[#888]">
              点击任意歌唱课一键载入干声、伴奏、多页乐谱与预分析旋律
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/library"
              onClick={onClose}
              className="rounded-lg border border-[#3a3a42] bg-[#25252b] px-2.5 py-1 text-xs text-[#ccc] hover:border-[#0a84ff] hover:text-white"
            >
              完整大厅 ↗
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-2 py-1 text-sm text-[#888] hover:bg-[#2a2a2f] hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* 12 册快捷网格 */}
        <div className="border-b border-[#2a2a30] bg-[#19191d] px-4 py-3">
          <div className="mb-2 flex items-center justify-between text-[11px] text-[#888]">
            <span>选择年级册次（9 册新版现行 + 3 册下学期更新）</span>
            <Link href="/admin" onClick={onClose} className="text-[#58a6ff] hover:underline">
              + 团队入库管理
            </Link>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {YUEJIAO_BOOKS.map((book) => {
              const active = selectedBook === book.code;
              const upcoming = book.availability === 'upcoming';
              const cnt = bookCounts[book.code] || 0;
              return (
                <button
                  key={book.code}
                  type="button"
                  onClick={() => setSelectedBook(book.code)}
                  className={`relative rounded-lg border px-1.5 py-1.5 text-center transition-colors cursor-pointer ${
                    active
                      ? 'border-[#0a84ff] bg-[#0a84ff]/20 text-white'
                      : upcoming
                        ? 'border-[#2c2c32] bg-[#141417] text-[#666] hover:border-[#444]'
                        : 'border-[#303038] bg-[#222227] text-[#ccc] hover:border-[#555]'
                  }`}
                >
                  <div className="text-xs font-bold leading-tight">{book.shortLabel}</div>
                  <div className="mt-0.5 text-[9px] leading-none text-[#888]">
                    {upcoming ? '待更新' : cnt > 0 ? `${cnt}首` : book.isPilot ? '样板' : '新版'}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 搜索与课型过滤 */}
          <div className="mt-2.5 flex items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索歌名、单元..."
              className="flex-1 rounded-lg border border-[#323238] bg-[#121215] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#0a84ff]"
            />
            <select
              value={lessonType}
              onChange={(e) => setLessonType(e.target.value)}
              className="rounded-lg border border-[#323238] bg-[#121215] px-2 py-1.5 text-xs text-[#ccc] outline-none focus:border-[#0a84ff]"
            >
              <option value="">全部课型</option>
              {(Object.keys(LESSON_TYPE_META) as LessonType[]).map((k) => (
                <option key={k} value={k}>
                  {LESSON_TYPE_META[k].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 曲目列表 */}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {currentBookMeta?.availability === 'upcoming' ? (
            <div className="mt-10 rounded-xl border border-dashed border-[#3a3a42] bg-[#1b1b20] p-6 text-center">
              <div className="text-2xl">⏳</div>
              <div className="mt-2 text-sm font-bold text-white">
                {currentBookMeta.label} · 新版教材下学期更新
              </div>
              <p className="mt-1.5 text-xs text-[#888] leading-relaxed">
                4、5、6 年级下册新课标教材将于下学期出版后第一时间同步制作上架，届时在线会员自动解锁更新。
              </p>
            </div>
          ) : !dbReady ? (
            <div className="mt-6 rounded-xl border border-[#ffd60a]/30 bg-[#ffd60a]/10 p-4 text-xs text-[#ffd60a] leading-relaxed">
              <div className="font-bold">⚠️ 教材库数据库表尚未初始化</div>
              <p className="mt-1 text-[#ddd]">
                请在 Supabase SQL Editor 中运行仓库内的建表脚本：
                <code className="mx-1 rounded bg-black/40 px-1.5 py-0.5">
                  supabase/migrations/20261203_textbook_library.sql
                </code>
                ，运行后即可在 <Link href="/admin" className="underline">/admin</Link> 上架教材曲目。
              </p>
            </div>
          ) : loading ? (
            <div className="py-12 text-center text-xs text-[#888]">正在加载本册曲目...</div>
          ) : groupedByUnit.length === 0 ? (
            <div className="mt-8 rounded-xl border border-dashed border-[#333] bg-[#1b1b1f] p-6 text-center">
              <div className="text-sm font-semibold text-[#bbb]">
                {currentBookMeta?.label || '该册'} 暂未上架匹配曲目
              </div>
              <p className="mt-1.5 text-xs text-[#777]">
                研究团队可前往管理后台快速上架本册歌唱课，或返回主工作台使用自由上传模式。
              </p>
              <Link
                href="/admin"
                onClick={onClose}
                className="mt-3 inline-block rounded-lg bg-[#0a84ff] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#0070e0]"
              >
                前往 /admin 上架曲目
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {groupedByUnit.map((group) => (
                <div key={`${group.unitNo}_${group.unitName}`}>
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-[#9ab4d6]">
                    <span className="rounded bg-[#0a84ff]/15 px-1.5 py-0.5 text-[10px] text-[#58a6ff]">
                      {group.unitNo <= 7 ? `第 ${group.unitNo} 单元` : '拓展板块'}
                    </span>
                    <span>{group.unitName}</span>
                  </div>
                  <div className="space-y-2">
                    {group.items.map((song) => {
                      const typeMeta =
                        LESSON_TYPE_META[song.lessonType] || LESSON_TYPE_META.core_singing;
                      const isCurrent = activeSongId === song.id;
                      return (
                        <button
                          key={song.id}
                          type="button"
                          onClick={() => {
                            onSelectSong(song.id);
                            onClose();
                          }}
                          className={`w-full rounded-xl border p-3 text-left transition-all cursor-pointer ${
                            isCurrent
                              ? 'border-[#30d158] bg-[#30d158]/10'
                              : 'border-[#2d2d34] bg-[#1f1f24] hover:border-[#0a84ff] hover:bg-[#24242b]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-bold text-white">
                                  《{song.title}》
                                </span>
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
                                {song.voiceMode === 'two_part' && (
                                  <span className="rounded bg-[#bf5af2]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#d896ff]">
                                    1+2 声部
                                  </span>
                                )}
                                {song.isFreeSample && (
                                  <span className="rounded bg-[#ffd60a]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#ffd60a]">
                                    ⭐ 免费样板
                                  </span>
                                )}
                              </div>
                              {song.subtitle && (
                                <div className="mt-0.5 text-[11px] text-[#888]">
                                  {song.subtitle}
                                </div>
                              )}
                            </div>
                            <span className="shrink-0 rounded-md bg-[#0a84ff]/20 px-2 py-1 text-[11px] font-bold text-[#58a6ff]">
                              {isCurrent ? '当前曲目' : '载入 ▶'}
                            </span>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-[#888]">
                            {song.keySignature && <span>调号 {song.keySignature}</span>}
                            {song.timeSignature && <span>拍号 {song.timeSignature}</span>}
                            {song.hasAccompaniment && <span>🎼 伴奏</span>}
                            {song.hasDemo && <span>🎧 原唱</span>}
                            {song.scorePageCount > 0 && <span>📄 {song.scorePageCount}页乐谱</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

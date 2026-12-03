/**
 * 教材歌唱评分曲库列表 API
 * GET /api/songs?bookCode=G6A&lessonType=two_part_choir&q=海鸥&includeDrafts=1
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { signStorageKey } from '@/storage/s3-storage';
import { isMissingTableError, verifyAdminAccess } from '@/lib/server-auth';
import {
  YUEJIAO_BOOKS,
  type LessonType,
  type SongStatus,
  type SongVoicePart,
  type TextbookSongSummary,
  type VoiceMode,
} from '@/lib/textbook-catalog';

interface RawSongRow {
  id: string;
  edition: string;
  stage: string;
  grade: number;
  semester: string;
  book_code: string;
  unit_no: number;
  unit_name: string;
  lesson_order: number;
  title: string;
  subtitle?: string | null;
  lesson_type: string;
  voice_mode: string;
  key_signature?: string | null;
  time_signature?: string | null;
  bpm?: number | null;
  duration?: number | null;
  tolerance?: number | null;
  teaching_tips?: string | null;
  tags?: unknown;
  demo_key?: string | null;
  accompaniment_key?: string | null;
  score_image_keys?: unknown;
  parts?: unknown;
  is_free_sample: boolean;
  offline_credit_cost: number;
  status: string;
  play_count: number;
  updated_at?: string;
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const bookCode = searchParams.get('bookCode')?.trim().toUpperCase() || '';
    const lessonType = searchParams.get('lessonType')?.trim() || '';
    const q = searchParams.get('q')?.trim().toLowerCase() || '';
    const wantsDrafts = searchParams.get('includeDrafts') === '1';

    let allowDrafts = false;
    if (wantsDrafts) {
      const admin = await verifyAdminAccess(request);
      allowDrafts = admin.allowed;
    }

    const supabase = getSupabaseClient();
    let query = supabase
      .from('textbook_songs')
      .select(
        'id, edition, stage, grade, semester, book_code, unit_no, unit_name, lesson_order, title, subtitle, lesson_type, voice_mode, key_signature, time_signature, bpm, duration, tolerance, teaching_tips, tags, demo_key, accompaniment_key, score_image_keys, parts, is_free_sample, offline_credit_cost, status, play_count, updated_at'
      )
      .order('grade', { ascending: true })
      .order('semester', { ascending: true })
      .order('unit_no', { ascending: true })
      .order('lesson_order', { ascending: true });

    if (!allowDrafts) {
      query = query.eq('status', 'published');
    }

    const { data, error } = await query;

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({
          success: true,
          dbReady: false,
          books: YUEJIAO_BOOKS,
          bookCounts: {},
          songs: [],
          message:
            '教材库数据表尚未初始化，请在 Supabase SQL Editor 中执行 supabase/migrations/20261203_textbook_library.sql',
        });
      }
      console.error('GET /api/songs Supabase error:', error);
      return NextResponse.json(
        { success: false, error: '查询教材曲库失败' },
        { status: 500 }
      );
    }

    const rows = (data || []) as RawSongRow[];

    // 统计各册次曲目总数（便于目录栏展示数量徽章）
    const bookCounts: Record<string, number> = {};
    for (const row of rows) {
      bookCounts[row.book_code] = (bookCounts[row.book_code] || 0) + 1;
    }

    // 过滤
    const filtered = rows.filter((row) => {
      if (bookCode && row.book_code.toUpperCase() !== bookCode) return false;
      if (lessonType && row.lesson_type !== lessonType) return false;
      if (q) {
        const hay = [
          row.title,
          row.subtitle || '',
          row.unit_name,
          row.book_code,
          ...(Array.isArray(row.tags) ? row.tags.map(String) : []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // 为缩略图签发封面 URL（取第 1 页乐谱）
    const songs: TextbookSongSummary[] = await Promise.all(
      filtered.map(async (row) => {
        const scoreKeys = Array.isArray(row.score_image_keys)
          ? row.score_image_keys.filter((k): k is string => typeof k === 'string' && k.length > 0)
          : [];
        const rawParts = Array.isArray(row.parts) ? (row.parts as SongVoicePart[]) : [];
        const coverUrl = scoreKeys[0] ? await signStorageKey(scoreKeys[0], 3600) : null;

        return {
          id: row.id,
          edition: row.edition,
          stage: row.stage,
          grade: row.grade,
          semester: row.semester,
          bookCode: row.book_code,
          unitNo: row.unit_no,
          unitName: row.unit_name,
          lessonOrder: row.lesson_order,
          title: row.title,
          subtitle: row.subtitle ?? null,
          lessonType: (row.lesson_type as LessonType) || 'core_singing',
          voiceMode: (row.voice_mode as VoiceMode) || 'unison',
          keySignature: row.key_signature ?? null,
          timeSignature: row.time_signature ?? null,
          bpm: row.bpm ?? null,
          duration: row.duration ?? null,
          tolerance: row.tolerance ?? null,
          teachingTips: row.teaching_tips ?? null,
          tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
          hasDemo: Boolean(row.demo_key),
          hasAccompaniment: Boolean(row.accompaniment_key),
          scorePageCount: scoreKeys.length,
          partCount: rawParts.length || 1,
          partLabels: rawParts.map((p) => p.label || p.id),
          coverUrl,
          isFreeSample: Boolean(row.is_free_sample),
          offlineCreditCost: row.offline_credit_cost ?? 5,
          status: (row.status as SongStatus) || 'draft',
          playCount: row.play_count ?? 0,
          updatedAt: row.updated_at,
        };
      })
    );

    return NextResponse.json({
      success: true,
      dbReady: true,
      books: YUEJIAO_BOOKS,
      bookCounts,
      songs,
    });
  } catch (error) {
    console.error('GET /api/songs error:', error);
    return NextResponse.json(
      { success: false, error: '加载教材曲库失败' },
      { status: 500 }
    );
  }
}

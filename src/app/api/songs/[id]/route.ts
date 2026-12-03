/**
 * 单首教材曲目详情 API（运行时将永久 key 实时签发为新鲜 URL，防 90 天过期）
 * GET /api/songs/[id]
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { signStorageKey } from '@/storage/s3-storage';
import { isMissingTableError, verifyAdminAccess } from '@/lib/server-auth';
import type {
  LessonType,
  PhraseMeta,
  SongStatus,
  SongVoicePart,
  TextbookSongDetail,
  VoiceMode,
} from '@/lib/textbook-catalog';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: '缺少曲目 ID' }, { status: 400 });
    }

    const supabase = getSupabaseClient();
    const { data: row, error } = await supabase
      .from('textbook_songs')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json(
          { success: false, error: '教材曲库表尚未初始化' },
          { status: 503 }
        );
      }
      console.error('GET /api/songs/[id] error:', error);
      return NextResponse.json({ success: false, error: '查询曲目失败' }, { status: 500 });
    }

    if (!row) {
      return NextResponse.json({ success: false, error: '未找到该教材曲目' }, { status: 404 });
    }

    // 非发布态曲目仅研究团队可读取
    if (row.status !== 'published') {
      const admin = await verifyAdminAccess(request);
      if (!admin.allowed) {
        return NextResponse.json(
          { success: false, error: '该曲目尚未上架发布' },
          { status: 403 }
        );
      }
    }

    const scoreKeys: string[] = Array.isArray(row.score_image_keys)
      ? row.score_image_keys.filter((k: unknown): k is string => typeof k === 'string' && k.length > 0)
      : [];
    const rawParts: SongVoicePart[] = Array.isArray(row.parts)
      ? (row.parts as SongVoicePart[])
      : [];

    // 并行签发新鲜 2 小时访问 URL（ADR-001）
    const [demoUrl, accompanimentUrl, scoreImageUrls, signedParts] = await Promise.all([
      signStorageKey(row.demo_key, 7200),
      signStorageKey(row.accompaniment_key, 7200),
      Promise.all(scoreKeys.map((k) => signStorageKey(k, 7200))),
      Promise.all(
        rawParts.map(async (part) => ({
          ...part,
          voiceUrl: (await signStorageKey(part.voiceKey, 7200)) || undefined,
          demoUrl: part.demoKey ? (await signStorageKey(part.demoKey, 7200)) || undefined : undefined,
        }))
      ),
    ]);

    const validScoreUrls = scoreImageUrls.filter((u): u is string => Boolean(u));

    // 异步递增课堂播放计数（不阻塞主响应）
    if (row.status === 'published') {
      supabase
        .from('textbook_songs')
        .update({ play_count: (row.play_count || 0) + 1 })
        .eq('id', id)
        .then(() => undefined, () => undefined);
    }

    const detail: TextbookSongDetail = {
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
      partCount: signedParts.length,
      partLabels: signedParts.map((p) => p.label || p.id),
      coverUrl: validScoreUrls[0] || null,
      isFreeSample: Boolean(row.is_free_sample),
      offlineCreditCost: row.offline_credit_cost ?? 5,
      status: (row.status as SongStatus) || 'draft',
      playCount: row.play_count ?? 0,
      updatedAt: row.updated_at,
      demoKey: row.demo_key ?? null,
      accompanimentKey: row.accompaniment_key ?? null,
      scoreImageKeys: scoreKeys,
      demoUrl,
      accompanimentUrl,
      scoreImageUrls: validScoreUrls,
      parts: signedParts,
      phrasesMeta: (row.phrases_meta as PhraseMeta[] | null) ?? null,
    };

    return NextResponse.json({ success: true, data: detail });
  } catch (error) {
    console.error('GET /api/songs/[id] error:', error);
    return NextResponse.json({ success: false, error: '获取曲目详情失败' }, { status: 500 });
  }
}

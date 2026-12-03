/**
 * 研究团队新增/入库教材曲目 API
 * POST /api/admin/songs
 */
import { NextRequest, NextResponse } from 'next/server';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { isMissingTableError, verifyAdminAccess } from '@/lib/server-auth';
import { DEFAULT_EDITION, getBookByCode } from '@/lib/textbook-catalog';

const melodyPointSchema = z.object({
  time: z.number(),
  midi: z.number(),
  vol: z.number(),
});

const voicePartSchema = z.object({
  id: z.string().min(1).max(32),
  label: z.string().min(1).max(40),
  voiceKey: z.string().min(1),
  demoKey: z.string().optional(),
  melodyData: z.array(melodyPointSchema).optional(),
  duration: z.number().optional(),
});

const createSongSchema = z.object({
  id: z.string().min(2).max(64).optional(),
  edition: z.string().min(1).max(64).default(DEFAULT_EDITION),
  stage: z.string().min(1).max(32).default('小学'),
  bookCode: z.string().min(2).max(16),
  grade: z.number().int().min(1).max(9).optional(),
  semester: z.enum(['上册', '下册']).optional(),
  unitNo: z.number().int().min(1).max(99).default(1),
  unitName: z.string().min(1).max(128),
  lessonOrder: z.number().int().min(1).max(99).default(1),
  title: z.string().min(1).max(128),
  subtitle: z.string().max(128).nullable().optional(),
  lessonType: z
    .enum([
      'core_singing',
      'two_part_choir',
      'performance_rhythm',
      'opera_practice',
      'extended_singing',
    ])
    .default('core_singing'),
  voiceMode: z.enum(['unison', 'two_part']).default('unison'),
  keySignature: z.string().max(32).nullable().optional(),
  timeSignature: z.string().max(32).nullable().optional(),
  bpm: z.number().int().min(30).max(260).nullable().optional(),
  duration: z.number().min(0).max(3600).nullable().optional(),
  tolerance: z.number().min(0.5).max(4).nullable().optional(),
  teachingTips: z.string().max(2000).nullable().optional(),
  tags: z.array(z.string().max(32)).default([]),
  demoKey: z.string().nullable().optional(),
  accompanimentKey: z.string().nullable().optional(),
  scoreImageKeys: z.array(z.string().min(1)).default([]),
  parts: z.array(voicePartSchema).min(1, '至少需要上传 1 条干声轨道'),
  isFreeSample: z.boolean().default(false),
  offlineCreditCost: z.number().int().min(0).max(999).default(5),
  status: z.enum(['draft', 'published', 'archived']).default('published'),
});

export async function POST(request: NextRequest) {
  const admin = await verifyAdminAccess(request);
  if (!admin.allowed) {
    return NextResponse.json(
      { success: false, error: '无管理权限，请先使用研究团队口令或管理员邮箱登录' },
      { status: 401 }
    );
  }

  try {
    const rawBody = await request.json();
    const parsed = createSongSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('；'),
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const bookCode = input.bookCode.toUpperCase();
    const bookMeta = getBookByCode(bookCode);
    const grade = input.grade ?? bookMeta?.grade ?? 6;
    const semester = input.semester ?? bookMeta?.semester ?? '上册';
    const id =
      input.id?.trim() ||
      `${bookCode.toLowerCase()}-u${input.unitNo}-${nanoid(6).toLowerCase()}`;

    const inferredDuration =
      input.duration ??
      input.parts.reduce((max, p) => Math.max(max, p.duration || 0), 0) ??
      null;

    const now = new Date().toISOString();
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('textbook_songs')
      .upsert(
        {
          id,
          edition: input.edition,
          stage: input.stage,
          grade,
          semester,
          book_code: bookCode,
          unit_no: input.unitNo,
          unit_name: input.unitName,
          lesson_order: input.lessonOrder,
          title: input.title,
          subtitle: input.subtitle || null,
          lesson_type: input.lessonType,
          voice_mode: input.voiceMode,
          key_signature: input.keySignature || null,
          time_signature: input.timeSignature || null,
          bpm: input.bpm ?? null,
          duration: inferredDuration || null,
          tolerance: input.tolerance ?? null,
          teaching_tips: input.teachingTips || null,
          tags: input.tags,
          demo_key: input.demoKey || null,
          accompaniment_key: input.accompanimentKey || null,
          score_image_keys: input.scoreImageKeys,
          parts: input.parts,
          is_free_sample: input.isFreeSample,
          offline_credit_cost: input.offlineCreditCost,
          status: input.status,
          created_by: admin.actor,
          updated_at: now,
        },
        { onConflict: 'id' }
      )
      .select('id, title, book_code, status')
      .single();

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json(
          {
            success: false,
            error:
              '数据库尚未建立 textbook_songs 表，请先在 Supabase SQL Editor 执行 supabase/migrations/20261203_textbook_library.sql',
          },
          { status: 503 }
        );
      }
      console.error('POST /api/admin/songs Supabase error:', error);
      return NextResponse.json(
        { success: false, error: `保存曲目失败：${error.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('POST /api/admin/songs error:', error);
    return NextResponse.json({ success: false, error: '保存曲目失败' }, { status: 500 });
  }
}

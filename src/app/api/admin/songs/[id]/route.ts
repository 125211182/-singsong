/**
 * 研究团队编辑 / 上下架 / 删除教材曲目 API
 * PATCH /api/admin/songs/[id]
 * DELETE /api/admin/songs/[id]
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { verifyAdminAccess } from '@/lib/server-auth';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await verifyAdminAccess(request);
  if (!admin.allowed) {
    return NextResponse.json({ success: false, error: '无管理权限' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json();

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    const directMap: Record<string, string> = {
      edition: 'edition',
      stage: 'stage',
      grade: 'grade',
      semester: 'semester',
      bookCode: 'book_code',
      unitNo: 'unit_no',
      unitName: 'unit_name',
      lessonOrder: 'lesson_order',
      title: 'title',
      subtitle: 'subtitle',
      lessonType: 'lesson_type',
      voiceMode: 'voice_mode',
      keySignature: 'key_signature',
      timeSignature: 'time_signature',
      bpm: 'bpm',
      duration: 'duration',
      tolerance: 'tolerance',
      teachingTips: 'teaching_tips',
      tags: 'tags',
      demoKey: 'demo_key',
      accompanimentKey: 'accompaniment_key',
      scoreImageKeys: 'score_image_keys',
      parts: 'parts',
      isFreeSample: 'is_free_sample',
      offlineCreditCost: 'offline_credit_cost',
      status: 'status',
    };

    for (const [camel, snake] of Object.entries(directMap)) {
      if (camel in body) {
        updatePayload[snake] = body[camel];
      }
    }

    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('textbook_songs')
      .update(updatePayload)
      .eq('id', id)
      .select('id, title, status, updated_at')
      .single();

    if (error) {
      console.error('PATCH /api/admin/songs/[id] error:', error);
      return NextResponse.json(
        { success: false, error: `更新失败：${error.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('PATCH /api/admin/songs/[id] error:', error);
    return NextResponse.json({ success: false, error: '更新失败' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await verifyAdminAccess(request);
  if (!admin.allowed) {
    return NextResponse.json({ success: false, error: '无管理权限' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const supabase = getSupabaseClient();
    const { error } = await supabase.from('textbook_songs').delete().eq('id', id);

    if (error) {
      console.error('DELETE /api/admin/songs/[id] error:', error);
      return NextResponse.json(
        { success: false, error: `删除失败：${error.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, id });
  } catch (error) {
    console.error('DELETE /api/admin/songs/[id] error:', error);
    return NextResponse.json({ success: false, error: '删除失败' }, { status: 500 });
  }
}

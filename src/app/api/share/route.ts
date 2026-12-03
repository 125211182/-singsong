/**
 * 分享API - 创建分享链接（兼容自由上传与教材曲库复用）
 * POST /api/share
 */

import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { nanoid } from 'nanoid';

function generateShareId(): string {
  return nanoid(10);
}

export async function POST(request: NextRequest) {
  const supabase = getSupabaseClient();
  try {
    const body = await request.json();
    const {
      voiceUrl,
      accompanimentUrl,
      scoreImageUrl,
      scores,
      phrases,
      songId,
      songTitle,
    } = body;

    if (!voiceUrl && !songId) {
      return NextResponse.json({ error: '缺少必要参数' }, { status: 400 });
    }

    const shareId = generateShareId();
    const baseRecord: Record<string, unknown> = {
      id: shareId,
      voice_url: voiceUrl || `song:${songId}`,
      accompaniment_url: accompanimentUrl || null,
      score_image_url: scoreImageUrl || null,
      scores: scores || null,
      phrases: phrases || null,
      created_at: new Date().toISOString(),
    };

    const extendedRecord =
      songId || songTitle
        ? { ...baseRecord, song_id: songId || null, song_title: songTitle || null }
        : baseRecord;

    let { error } = await supabase
      .from('singing_shares')
      .insert(extendedRecord)
      .select('id')
      .single();

    // 若线上旧表尚未执行新增列迁移，自动回退写入基础列，确保分享 100% 不中断
    if (error && (songId || songTitle) && error.message?.includes('column')) {
      const retry = await supabase
        .from('singing_shares')
        .insert(baseRecord)
        .select('id')
        .single();
      error = retry.error;
    }

    if (error) {
      console.error('Supabase insert error:', error);
      return NextResponse.json({ error: '保存分享数据失败' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      shareId,
    });
  } catch (error) {
    console.error('Share API error:', error);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}

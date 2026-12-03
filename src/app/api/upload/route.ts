/**
 * 上传API - 上传文件到对象存储
 * POST /api/upload
 * 同时返回永久 key（供教材曲库长期入库）与签名 url（供临时预览/分享）
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  inferContentType,
  signStorageKey,
  uploadBufferToStorage,
} from '@/storage/s3-storage';

export const runtime = 'nodejs';
export const maxDuration = 300; // 5分钟超时

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const type = (formData.get('type') as string) || 'files'; // voice, accompaniment, demo, score, recording, textbook_*

    if (!file) {
      return NextResponse.json({ error: '缺少文件', success: false }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const timestamp = Date.now();
    const safeOrigName = file.name.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
    const safePrefix = type.replace(/[^a-zA-Z0-9/_-]/g, '');
    const fileName = `${safePrefix || 'files'}/${timestamp}_${safeOrigName}`;
    const contentType = inferContentType(file.name);

    const key = await uploadBufferToStorage({
      buffer,
      fileName,
      contentType,
    });

    // 保留 90 天签名 URL 兼容现有课堂分享，教材库则保存 key 并在读取时实时签发
    const url = await signStorageKey(key, 7776000);

    return NextResponse.json({
      success: true,
      key,
      url,
      size: buffer.length,
      contentType,
    });
  } catch (error) {
    console.error('Upload API error:', error);
    const errorMessage = error instanceof Error ? error.message : '上传失败';
    return NextResponse.json(
      { error: errorMessage, success: false },
      { status: 500 }
    );
  }
}

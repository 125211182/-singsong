// ================= 对象存储统一封装（永久 Key 写入 + 运行时动态签名） =================
import { S3Storage } from 'coze-coding-dev-sdk';

let storageInstance: S3Storage | null = null;

export function getStorage(): S3Storage {
  if (!storageInstance) {
    storageInstance = new S3Storage({
      endpointUrl: process.env.COZE_BUCKET_ENDPOINT_URL,
      accessKey: '',
      secretKey: '',
      bucketName: process.env.COZE_BUCKET_NAME,
      region: 'cn-beijing',
    });
  }
  return storageInstance;
}

const CONTENT_TYPES: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

export function inferContentType(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  return CONTENT_TYPES[ext] || 'application/octet-stream';
}

export async function uploadBufferToStorage(params: {
  buffer: Buffer;
  fileName: string;
  contentType?: string;
}): Promise<string> {
  const storage = getStorage();
  return storage.uploadFile({
    fileContent: params.buffer,
    fileName: params.fileName,
    contentType: params.contentType || inferContentType(params.fileName),
  });
}

/**
 * 将永久对象存储 key 实时签发为短期可访问 URL（默认 2 小时），
 * 解决教材库长期存储 90 天签名过期问题（ADR-001）。
 * 若传入值本身已是 http(s) 外链或 data URL，则直接原样返回。
 */
export async function signStorageKey(
  keyOrUrl: string | null | undefined,
  expireTime = 7200
): Promise<string | null> {
  if (!keyOrUrl) return null;
  if (
    keyOrUrl.startsWith('http://') ||
    keyOrUrl.startsWith('https://') ||
    keyOrUrl.startsWith('data:')
  ) {
    return keyOrUrl;
  }
  try {
    const storage = getStorage();
    return await storage.generatePresignedUrl({
      key: keyOrUrl,
      expireTime,
    });
  } catch (err) {
    console.error('signStorageKey failed:', keyOrUrl, err);
    return null;
  }
}

#!/usr/bin/env npx tsx
/**
 * 智声评 · 教材曲库一键批量入库脚本（支持整册自动上传音谱 + 预提取标准旋律 + 写入数据库）
 *
 * 使用方法（部署最新版代码到扣子、执行 Supabase 建表 SQL 并设置 ADMIN_PASSWORD 后）：
 *   npx tsx scripts/batch_upload_book.ts \
 *     --dir scripts/output/G6A \
 *     --url https://ff6a33e2-7359-481f-97fc-7b90c964c556.dev.coze.site \
 *     --password "你的ADMIN_PASSWORD" \
 *     --status published
 *
 * 可选参数：
 *   --only g6a-13   仅上传指定单曲测试
 *   --status draft  先存为草稿，在 /admin 试听后再上架
 */

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { extractMelody, type MelodyPoint } from '../src/lib/audio-analysis';
import { DEFAULT_EDITION } from '../src/lib/textbook-catalog';

interface LessonMetaJson {
  code: string;
  bookCode?: string;
  unitNo: number;
  unitName: string;
  lessonOrder: number;
  title: string;
  subtitle?: string;
  lessonType: string;
  voiceMode: 'unison' | 'two_part';
  keySignature?: string;
  timeSignature?: string;
  isFreeSample?: boolean;
  scoreFiles?: string[];
}

function parseArgs() {
  const args = process.argv.slice(2);
  const out: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--') && i + 1 < args.length) {
      out[args[i].slice(2)] = args[i + 1];
      i++;
    }
  }
  return out;
}

function findFfmpeg(): string {
  const localVenv = path.resolve(process.cwd(), '.venv-audio/bin/ffmpeg');
  if (fs.existsSync(localVenv)) return localVenv;
  return 'ffmpeg';
}

/**
 * 使用 ffmpeg 解码任意音频为 22050Hz 单声道 Float32 PCM，并复用 src/lib/audio-analysis.ts 的 extractMelody
 */
function extractMelodyFromMp3(audioPath: string): { melodyData: MelodyPoint[]; duration: number } {
  const ffmpeg = findFfmpeg();
  const sampleRate = 22050;
  const pcmBuf = execFileSync(
    ffmpeg,
    ['-v', 'error', '-i', audioPath, '-f', 'f32le', '-ac', '1', '-ar', String(sampleRate), 'pipe:1'],
    { maxBuffer: 128 * 1024 * 1024 }
  );

  const sampleCount = Math.floor(pcmBuf.byteLength / 4);
  const floatData = new Float32Array(
    pcmBuf.buffer,
    pcmBuf.byteOffset,
    sampleCount
  );
  const duration = Math.round((sampleCount / sampleRate) * 10) / 10;

  const fakeBuffer = {
    sampleRate,
    length: sampleCount,
    duration: sampleCount / sampleRate,
    numberOfChannels: 1,
    getChannelData: () => floatData,
  } as unknown as AudioBuffer;

  const melodyData = extractMelody(fakeBuffer);
  return { melodyData, duration };
}

async function uploadLocalFile(
  baseUrl: string,
  cookieHeader: string,
  filePath: string,
  type: string
): Promise<string> {
  const fileBuf = fs.readFileSync(filePath);
  const fileName = path.basename(filePath);
  const ext = path.extname(fileName).toLowerCase();
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.mp3'
          ? 'audio/mpeg'
          : 'application/octet-stream';

  const form = new FormData();
  form.append('file', new Blob([fileBuf], { type: mime }), fileName);
  form.append('type', type);

  const res = await fetch(`${baseUrl}/api/upload`, {
    method: 'POST',
    headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
    body: form,
  });
  const json = (await res.json()) as { success?: boolean; key?: string; error?: string };
  if (!res.ok || !json.success || !json.key) {
    throw new Error(`上传 ${fileName} 失败: ${json.error || res.statusText}`);
  }
  return json.key;
}

async function loginAdmin(baseUrl: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/admin/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const json = (await res.json()) as { success?: boolean; error?: string };
  if (!res.ok || !json.success) {
    throw new Error(`管理员口令登录失败：${json.error || res.statusText}`);
  }
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/zsp_admin_session=[^;]+/);
  if (!match) {
    throw new Error('登录成功但未收到会话 Cookie');
  }
  return match[0];
}

async function main() {
  const opts = parseArgs();
  const dir = path.resolve(opts.dir || 'scripts/output/G6A');
  const baseUrl = (opts.url || process.env.ZSP_BASE_URL || '').replace(/\/+$/, '');
  const password = opts.password || process.env.ADMIN_PASSWORD || '';
  const status = opts.status === 'draft' ? 'draft' : 'published';
  const only = opts.only || '';

  if (!baseUrl || !password) {
    console.error(
      '❌ 用法：npx tsx scripts/batch_upload_book.ts --dir scripts/output/G6A --url <站点URL> --password <ADMIN_PASSWORD>'
    );
    process.exit(1);
  }

  console.log(`🔐 正在登录管理后台 ${baseUrl} ...`);
  const cookieHeader = await loginAdmin(baseUrl, password);
  console.log('✅ 管理后台鉴权成功！\n');

  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .map((d) => d.name)
    .sort();

  let okCount = 0;
  for (const folderName of entries) {
    const folder = path.join(dir, folderName);
    const metaPath = path.join(folder, 'meta.json');
    if (!fs.existsSync(metaPath)) continue;

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as LessonMetaJson;
    if (only && meta.code !== only) continue;

    const bookCode = (meta.bookCode || 'G6A').toUpperCase();
    console.log(`📦 处理中：${meta.code} 《${meta.title}》 (${meta.voiceMode}) ...`);

    // 1. 上传乐谱多页 PNG
    const scoreFiles = (
      meta.scoreFiles ||
      fs.readdirSync(folder).filter((f) => /^score_\d+\.(png|jpe?g|webp)$/i.test(f)).sort()
    ).filter((f) => fs.existsSync(path.join(folder, f)));

    const scoreImageKeys: string[] = [];
    for (const sf of scoreFiles) {
      const k = await uploadLocalFile(
        baseUrl,
        cookieHeader,
        path.join(folder, sf),
        `textbook/${bookCode.toLowerCase()}/score`
      );
      scoreImageKeys.push(k);
    }

    // 2. 上传伴奏与完整原唱
    const accPath = path.join(folder, 'accompaniment.mp3');
    const demoPath = path.join(folder, 'demo.mp3');
    const accompanimentKey = fs.existsSync(accPath)
      ? await uploadLocalFile(baseUrl, cookieHeader, accPath, `textbook/${bookCode.toLowerCase()}/acc`)
      : null;
    const demoKey = fs.existsSync(demoPath)
      ? await uploadLocalFile(baseUrl, cookieHeader, demoPath, `textbook/${bookCode.toLowerCase()}/demo`)
      : null;

    // 3. 上传声部干声并预提取标准旋律
    const parts: {
      id: string;
      label: string;
      voiceKey: string;
      demoKey?: string;
      melodyData: MelodyPoint[];
      duration: number;
    }[] = [];

    const partDefs =
      meta.voiceMode === 'two_part'
        ? [
            { id: 'part1', label: '一声部', voiceFile: 'voice_part1.mp3', demoFile: 'demo_part1.mp3' },
            { id: 'part2', label: '二声部', voiceFile: 'voice_part2.mp3', demoFile: 'demo_part2.mp3' },
          ]
        : [{ id: 'main', label: '主旋律', voiceFile: 'voice_main.mp3', demoFile: '' }];

    for (const pd of partDefs) {
      const vp = path.join(folder, pd.voiceFile);
      if (!fs.existsSync(vp)) {
        throw new Error(`缺少干声文件：${vp}（请先运行 batch_separate_vocals.py）`);
      }
      const { melodyData, duration } = extractMelodyFromMp3(vp);
      const voiceKey = await uploadLocalFile(
        baseUrl,
        cookieHeader,
        vp,
        `textbook/${bookCode.toLowerCase()}/voice`
      );
      let partDemoKey: string | undefined;
      if (pd.demoFile && fs.existsSync(path.join(folder, pd.demoFile))) {
        partDemoKey = await uploadLocalFile(
          baseUrl,
          cookieHeader,
          path.join(folder, pd.demoFile),
          `textbook/${bookCode.toLowerCase()}/part_demo`
        );
      }
      parts.push({
        id: pd.id,
        label: pd.label,
        voiceKey,
        demoKey: partDemoKey,
        melodyData,
        duration,
      });
    }

    // 4. 写入教材曲库数据库
    const saveRes = await fetch(`${baseUrl}/api/admin/songs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
      },
      body: JSON.stringify({
        id: meta.code,
        edition: DEFAULT_EDITION,
        stage: '小学',
        bookCode,
        unitNo: meta.unitNo,
        unitName: meta.unitName,
        lessonOrder: meta.lessonOrder,
        title: meta.title,
        subtitle: meta.subtitle || null,
        lessonType: meta.lessonType,
        voiceMode: meta.voiceMode,
        keySignature: meta.keySignature || null,
        timeSignature: meta.timeSignature || null,
        demoKey,
        accompanimentKey,
        scoreImageKeys,
        parts,
        isFreeSample: Boolean(meta.isFreeSample),
        offlineCreditCost: 5,
        status,
      }),
    });

    const saveJson = (await saveRes.json()) as { success?: boolean; error?: string };
    if (!saveRes.ok || !saveJson.success) {
      throw new Error(`入库 ${meta.code} 失败：${saveJson.error || saveRes.statusText}`);
    }

    okCount++;
    console.log(
      `   ✅ 已入库《${meta.title}》（${parts.length}轨干声 / ${scoreImageKeys.length}页乐谱 / 状态：${status}）`
    );
  }

  console.log(`\n🎉 批量入库完成！共成功上架 ${okCount} 首曲目。`);
}

main().catch((err) => {
  console.error('❌ 批量入库出错:', err);
  process.exit(1);
});

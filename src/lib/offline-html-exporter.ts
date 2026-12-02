import {
  CONFIG,
  RANK_TIERS,
  TITLE_COMMENTS,
  audioBufferToWav,
  type MelodyPoint,
} from '@/lib/audio-analysis';

export interface OfflineExportInput {
  songTitle: string;
  refBuffer: AudioBuffer;
  refFile?: Blob | null;
  accBuffer?: AudioBuffer | null;
  accFile?: Blob | null;
  scoreImage?: string | null;
  melodyData: MelodyPoint[];
  onProgress?: (text: string) => void;
}

export interface OfflineExportResult {
  html: string;
  fileName: string;
  sizeBytes: number;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScriptTag(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || '课堂曲目';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('读取文件数据失败'));
    reader.readAsDataURL(blob);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('读取图片数据失败'));
    reader.readAsDataURL(blob);
  });
}

/**
 * 优先保留原始压缩音频（如 MP3/M4A/OGG 且 <= 12MB）以保持离线 HTML 体积精简；
 * 若为超大 WAV 或无原始文件，则自动降采样为 22.05kHz 单声道 WAV。
 */
async function prepareAudioForOffline(
  buffer: AudioBuffer,
  originalFile?: Blob | null
): Promise<{ base64: string; mime: string }> {
  const MAX_RAW_BYTES = 12 * 1024 * 1024;
  const isWav =
    originalFile &&
    (originalFile.type === 'audio/wav' || originalFile.type === 'audio/x-wav');

  if (originalFile && originalFile.size > 0 && originalFile.size <= MAX_RAW_BYTES && !isWav) {
    const base64 = await blobToBase64(originalFile);
    return { base64, mime: originalFile.type || 'audio/mpeg' };
  }

  // 对大体积 WAV 或仅有 AudioBuffer 的情况，降采样至 22.05kHz 单声道 WAV
  const wavBlob = audioBufferToWav(buffer, 22050);
  if (originalFile && originalFile.size > 0 && originalFile.size < wavBlob.size) {
    const base64 = await blobToBase64(originalFile);
    return { base64, mime: originalFile.type || 'audio/wav' };
  }

  const base64 = await blobToBase64(wavBlob);
  return { base64, mime: 'audio/wav' };
}

async function prepareScoreImageForOffline(scoreImage?: string | null): Promise<string | null> {
  if (!scoreImage) return null;
  if (scoreImage.startsWith('data:')) return scoreImage;
  try {
    const res = await fetch(scoreImage);
    const blob = await res.blob();
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

export async function generateOfflineHtmlPackage(
  input: OfflineExportInput
): Promise<OfflineExportResult> {
  const {
    songTitle,
    refBuffer,
    refFile,
    accBuffer,
    accFile,
    scoreImage,
    melodyData,
    onProgress,
  } = input;

  onProgress?.('正在打包范唱干声...');
  const refAudio = await prepareAudioForOffline(refBuffer, refFile);

  let accAudio: { base64: string; mime: string } | null = null;
  if (accBuffer) {
    onProgress?.('正在打包伴奏音频...');
    accAudio = await prepareAudioForOffline(accBuffer, accFile);
  }

  let embeddedScoreImage: string | null = null;
  if (scoreImage) {
    onProgress?.('正在嵌入乐谱图片...');
    embeddedScoreImage = await prepareScoreImageForOffline(scoreImage);
  }

  onProgress?.('正在生成离线 HTML 文件...');

  // 压缩旋律点精度以显著减小嵌入 JSON 体积
  const compactMelody = melodyData.map((m) => [
    Math.round(m.time * 1000) / 1000,
    Math.round(m.midi * 100) / 100,
    Math.round(m.vol * 10000) / 10000,
  ]);

  const embeddedPayload = {
    songTitle: songTitle || '课堂曲目',
    exportedAt: new Date().toISOString(),
    config: CONFIG,
    rankTiers: RANK_TIERS,
    titleComments: TITLE_COMMENTS,
    refAudio,
    accAudio,
    scoreImage: embeddedScoreImage,
    melody: compactMelody,
  };

  const safeTitle = escapeHtml(songTitle || '课堂曲目');
  const html = buildStandaloneHtml(safeTitle, safeJsonForScriptTag(embeddedPayload));
  const fileName = `智声评-${sanitizeFileName(songTitle || '课堂曲目')}-离线版.html`;
  const sizeBytes = new Blob([html], { type: 'text/html;charset=utf-8' }).size;

  return { html, fileName, sizeBytes };
}

export function triggerHtmlDownload(html: string, fileName: string): void {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function buildStandaloneHtml(safeTitle: string, embeddedJson: string): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<title>智声评 · ${safeTitle}（离线课堂版）</title>
<style>
  :root {
    --background: #121214;
    --foreground: #e0e0e0;
    --panel: #1e1e20;
    --primary: #0a84ff;
    --success: #30d158;
    --danger: #ff453a;
    --warning: #ffd60a;
    --border: #333;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    height: 100%;
    background: var(--background);
    color: var(--foreground);
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", Roboto, sans-serif;
    overflow: hidden;
  }
  .hidden { display: none !important; }

  /* 离线提示条 */
  .mic-warning-banner {
    background: rgba(255, 159, 10, 0.15);
    border-bottom: 1px solid rgba(255, 159, 10, 0.45);
    color: #ffd60a;
    padding: 8px 16px;
    font-size: 13px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;
  }
  .mic-warning-banner button {
    background: rgba(255, 214, 10, 0.2);
    border: 1px solid rgba(255, 214, 10, 0.4);
    color: #ffd60a;
    border-radius: 6px;
    padding: 3px 10px;
    cursor: pointer;
    font-size: 12px;
  }

  /* Loading */
  .loading-overlay {
    position: fixed;
    inset: 0;
    z-index: 999;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: rgba(0,0,0,0.85);
    backdrop-filter: blur(4px);
  }
  .spinner {
    width: 48px;
    height: 48px;
    border: 4px solid #333;
    border-top-color: #0a84ff;
    border-radius: 50%;
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  .loading-text {
    margin-top: 18px;
    font-size: 15px;
    font-weight: 700;
    color: #fff;
  }

  /* 整体布局 */
  .app-shell {
    display: flex;
    flex-direction: column;
    height: 100vh;
    overflow: hidden;
  }
  .desktop-root {
    display: flex;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  /* 左侧课堂记录 */
  .sidebar {
    width: 320px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    border-right: 1px solid #333;
    background: #18181a;
    height: 100%;
  }
  .sidebar-header {
    padding: 18px 20px;
    border-bottom: 1px solid #333;
    background: #1c1c1f;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 16px;
    font-weight: 700;
    color: #fff;
  }
  .sidebar-count { color: var(--primary); }
  .sidebar-body {
    flex: 1;
    overflow-y: auto;
    padding: 15px;
  }
  .empty-tip {
    margin-top: 50px;
    text-align: center;
    font-size: 13px;
    color: #555;
    line-height: 1.7;
  }
  .sidebar-footer {
    border-top: 1px solid #333;
    padding: 14px 15px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .offline-pill {
    text-align: center;
    font-size: 12px;
    color: #30d158;
    background: rgba(48, 209, 88, 0.1);
    border: 1px solid rgba(48, 209, 88, 0.3);
    border-radius: 8px;
    padding: 8px 10px;
  }
  .btn-reset {
    width: 100%;
    border: none;
    border-radius: 8px;
    background: #333;
    color: #bbb;
    padding: 11px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.2s;
  }
  .btn-reset:hover { background: #444; color: #fff; }

  /* 右侧主区 */
  .right-area {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }
  .top-row {
    display: flex;
    flex-shrink: 0;
    min-height: 0;
  }
  .console-wrap {
    flex: 1;
    min-width: 0;
    padding: 14px;
    border-right: 1px solid #333;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .console-card {
    width: 100%;
    max-width: 1200px;
    border-radius: 16px;
    background: #1e1e20;
    padding: 18px;
    border: 1px solid #333;
    box-shadow: 0 10px 40px rgba(0,0,0,0.4);
  }
  .console-title {
    margin: 0 0 16px 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 17px;
    font-weight: 700;
    color: #fff;
    flex-wrap: wrap;
  }
  .badge-tag {
    font-size: 11px;
    background: rgba(48, 209, 88, 0.15);
    color: #30d158;
    border: 1px solid rgba(48, 209, 88, 0.35);
    padding: 2px 7px;
    border-radius: 5px;
    margin-left: 6px;
    font-weight: 600;
  }
  .status-student {
    font-size: 14px;
    font-weight: 700;
    color: var(--primary);
  }

  /* 3 槽位 */
  .slot-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
    margin-bottom: 16px;
  }
  .track-slot {
    background: #252528;
    border: 1px dashed #555;
    padding: 10px;
    border-radius: 8px;
    text-align: center;
    cursor: pointer;
    transition: 0.25s;
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-height: 78px;
  }
  .track-slot:hover { border-color: var(--primary); background: #2a2a2d; }
  .track-slot.loaded {
    border-color: var(--success);
    color: var(--success);
    background: rgba(48, 209, 88, 0.06);
    border-style: solid;
  }
  .icon-status { font-size: 20px; display: block; margin-bottom: 4px; }
  .slot-label { font-size: 13px; font-weight: 700; color: #fff; display: block; margin-bottom: 2px; }
  .slot-desc { font-size: 11px; color: #888; }

  /* 实时画布 */
  .stage-box {
    position: relative;
    height: 240px;
    margin-bottom: 16px;
    border-radius: 12px;
    overflow: hidden;
    border: 2px solid #333;
    background: #000;
  }
  .stage-box canvas { display: block; width: 100%; height: 100%; }
  .realtime-hud {
    position: absolute;
    right: 15px;
    top: 15px;
    text-align: right;
    pointer-events: none;
  }
  .realtime-score { font-size: 32px; font-weight: 900; color: var(--success); }
  .realtime-status { margin-top: 4px; font-size: 13px; color: #aaa; }

  /* 控制按钮 */
  .btn-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .btn {
    padding: 15px;
    border: none;
    border-radius: 10px;
    font-weight: 700;
    font-size: 15px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    transition: 0.2s;
  }
  .btn:disabled { opacity: 0.3; cursor: not-allowed; filter: grayscale(1); }
  .btn-start { background: linear-gradient(135deg, #30d158, #208a3a); color: #000; }
  .btn-stop { background: var(--danger); color: #fff; }

  /* 乐谱视窗 */
  .score-pane {
    width: 460px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: #151517;
    border-bottom: 1px solid #333;
  }
  .score-header {
    padding: 15px 24px;
    border-bottom: 1px solid #333;
    background: #1c1c1f;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .score-header strong { font-size: 17px; color: #fff; }
  .score-header span { font-size: 12px; color: #666; }
  .score-body {
    flex: 1;
    overflow-y: auto;
    padding: 20px;
    display: flex;
    flex-direction: column;
    max-height: 460px;
    background-image: radial-gradient(#222 1px, transparent 1px);
    background-size: 20px 20px;
  }
  .score-body img {
    margin: auto;
    width: 100%;
    border-radius: 8px;
    box-shadow: 0 4px 10px rgba(0,0,0,0.5);
  }
  .score-empty {
    margin: auto;
    text-align: center;
    color: #555;
    font-size: 14px;
    line-height: 1.8;
  }

  /* 演唱画像区 */
  .portrait-section {
    flex: 1;
    min-height: 260px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    border-top: 1px solid #333;
    padding: 12px;
  }
  .portrait-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-radius: 8px;
    background: #1c1c1f;
    border: 1px solid #333;
    padding: 9px 14px;
    font-size: 14px;
    font-weight: 700;
    color: #fff;
    cursor: pointer;
    margin-bottom: 8px;
  }
  .portrait-toggle:hover { background: #242427; }
  .portrait-toolbar {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 8px;
  }
  .portrait-select {
    font-size: 12px;
    background: #2a2a2d;
    border: 1px solid #444;
    border-radius: 6px;
    padding: 4px 8px;
    color: #fff;
  }
  .portrait-box {
    flex: 1;
    min-height: 180px;
    min-width: 0;
    border-radius: 12px;
    background: #1e1e20;
    border: 1px solid #333;
    padding: 10px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .portrait-placeholder {
    margin: auto;
    color: #555;
    font-size: 14px;
    text-align: center;
  }
  .portrait-canvas-wrap {
    flex: 1;
    min-height: 150px;
    min-width: 0;
    width: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    border-radius: 8px;
    border: 1px solid #3a3a3d;
  }
  .portrait-legend {
    margin-top: 6px;
    font-size: 11px;
    color: #888;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }

  /* 学生卡片样式 */
  .student-card {
    background: linear-gradient(135deg, #252528, #1e1e20);
    border-radius: 12px;
    padding: 16px;
    margin-bottom: 16px;
    border-left: 4px solid #666;
    box-shadow: 0 2px 8px rgba(0,0,0,0.3);
  }
  .card-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid #333;
  }
  .stu-name { font-weight: 700; font-size: 15px; color: #fff; }
  .rank-badge {
    font-size: 11px;
    font-weight: 900;
    padding: 3px 7px;
    border-radius: 5px;
    color: #000;
    margin-left: 6px;
  }
  .rank-title { font-size: 12px; font-weight: 700; margin-left: 6px; }
  .stu-total { font-weight: 800; font-size: 20px; }
  .dim-bars { display: flex; flex-direction: column; gap: 7px; margin-bottom: 12px; }
  .dim-row { display: flex; align-items: center; font-size: 11px; color: #bbb; }
  .dim-label { width: 34px; font-weight: 600; }
  .dim-track { flex: 1; height: 6px; background: #333; border-radius: 4px; margin: 0 8px; overflow: hidden; }
  .dim-fill { height: 100%; border-radius: 4px; }
  .dim-score { min-width: 24px; text-align: right; font-weight: 700; font-size: 12px; }
  .pro-comment {
    font-size: 12px;
    line-height: 1.6;
    color: #ccc;
    background: rgba(0,0,0,0.22);
    padding: 11px;
    border-radius: 8px;
    margin-bottom: 10px;
    border: 1px solid #333;
  }
  .comment-item { margin-bottom: 7px; display: flex; gap: 6px; }
  .comment-item:last-child { margin-bottom: 0; }
  .c-label { color: var(--primary); font-weight: 700; white-space: nowrap; }
  audio { width: 100%; height: 30px; margin-top: 10px; border-radius: 6px; }

  .phrase-details {
    background: #1b1b1e;
    border: 1px solid #333;
    border-radius: 10px;
    overflow: hidden;
    margin-top: 10px;
  }
  .phrase-details-header {
    background: rgba(10,132,255,0.1);
    padding: 9px 12px;
    border-bottom: 1px solid #333;
    font-weight: 700;
    font-size: 12px;
    color: var(--primary);
    display: flex;
    justify-content: space-between;
  }
  .phrase-details-content {
    max-height: 280px;
    overflow-y: auto;
    padding: 8px 10px;
  }
  .phrase-item {
    display: flex;
    align-items: center;
    gap: 8px;
    background: #242427;
    border: 1px solid #333;
    border-radius: 7px;
    padding: 8px 10px;
    margin-bottom: 8px;
  }
  .phrase-item:last-child { margin-bottom: 0; }
  .phrase-time-badge {
    background: #3b3b3f;
    color: #fff;
    font-weight: 700;
    font-size: 10px;
    border-radius: 5px;
    padding: 4px 6px;
    white-space: nowrap;
  }
  .phrase-scores { display: flex; flex: 1; gap: 5px; }
  .phrase-score-item {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    background: rgba(0,0,0,0.25);
    border-radius: 5px;
    padding: 4px;
  }
  .phrase-label { font-size: 9px; color: #999; }
  .score-high { color: #30d158; font-weight: 800; font-size: 13px; }
  .score-good { color: #0a84ff; font-weight: 800; font-size: 13px; }
  .score-low { color: #ff453a; font-weight: 800; font-size: 13px; }

  /* 移动端自适应 */
  .mobile-tabs { display: none; }
  @media (max-width: 900px) {
    .desktop-root { flex-direction: column; overflow-y: auto; padding-bottom: 64px; }
    .sidebar { width: 100%; height: auto; border-right: none; border-bottom: 1px solid #333; }
    .top-row { flex-direction: column; }
    .console-wrap { border-right: none; padding: 10px; }
    .score-pane { width: 100%; }
    .stage-box { height: 170px; }
    .mobile-hide { display: none !important; }
    .mobile-tabs {
      display: flex;
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      background: #1c1c1f;
      border-top: 1px solid #333;
      z-index: 50;
    }
    .mobile-tab-btn {
      flex: 1;
      background: transparent;
      border: none;
      border-top: 2px solid transparent;
      color: #777;
      padding: 10px 4px;
      font-size: 12px;
      cursor: pointer;
    }
    .mobile-tab-btn.active {
      color: var(--primary);
      border-top-color: var(--primary);
    }
  }
</style>
</head>
<body>
<div class="app-shell">
  <div id="loadingOverlay" class="loading-overlay">
    <div class="spinner"></div>
    <div id="loadingText" class="loading-text">正在初始化离线课堂资源...</div>
  </div>

  <div id="micWarningBanner" class="mic-warning-banner hidden">
    <span>⚠️ 当前浏览器限制了本地文件麦克风权限，请使用 Chrome 或 Edge 浏览器打开此离线 HTML 文件以正常评测。</span>
    <button id="dismissMicWarn" type="button">知道了</button>
  </div>

  <div class="desktop-root">
    <!-- 左侧：课堂记录 -->
    <aside id="paneRecords" class="sidebar">
      <div class="sidebar-header">
        <span>📋 课堂记录</span>
        <span id="studentCount" class="sidebar-count">0 / 4</span>
      </div>
      <div id="studentList" class="sidebar-body">
        <div class="empty-tip">暂无记录<br />请点击右侧「开始」进行评测</div>
      </div>
      <div class="sidebar-footer">
        <div class="offline-pill">📦 离线课堂版 · 无需联网</div>
        <button id="btnReset" class="btn-reset" type="button">重置课堂</button>
      </div>
    </aside>

    <!-- 右侧整体：主控台 + 乐谱 + 演唱画像 -->
    <main class="right-area">
      <div class="top-row">
        <!-- 中间：主控台 -->
        <section id="paneMain" class="console-wrap">
          <div class="console-card">
            <h2 class="console-title">
              <span>🎹 智声评 · <span id="songTitleDisplay">${safeTitle}</span><span class="badge-tag">离线版 V9.0</span></span>
              <span id="currentStudentHint" class="status-student">正在加载...</span>
            </h2>

            <div class="slot-grid">
              <div id="slotRef" class="track-slot">
                <span id="iconRef" class="icon-status">🗣️</span>
                <span id="labelRef" class="slot-label">1. 干声(必选)</span>
                <span class="slot-desc">点击可更换</span>
              </div>
              <div id="slotAcc" class="track-slot">
                <span id="iconAcc" class="icon-status">🎼</span>
                <span id="labelAcc" class="slot-label">2. 伴奏(可选)</span>
                <span class="slot-desc">点击可更换</span>
              </div>
              <div id="slotScore" class="track-slot">
                <span id="iconScore" class="icon-status">📄</span>
                <span id="labelScore" class="slot-label">3. 乐谱(可选)</span>
                <span class="slot-desc">点击可更换</span>
              </div>
            </div>

            <input id="inputRef" type="file" accept="audio/*" class="hidden" />
            <input id="inputAcc" type="file" accept="audio/*" class="hidden" />
            <input id="inputScore" type="file" accept="image/*" class="hidden" />

            <div class="stage-box">
              <canvas id="stageCanvas"></canvas>
              <div class="realtime-hud">
                <div id="realtimeScore" class="realtime-score">--</div>
                <div id="realtimeStatus" class="realtime-status">Ready</div>
              </div>
            </div>

            <div class="btn-row">
              <button id="btnStart" class="btn btn-start" type="button" disabled>🎙️ 第 1 位同学 (开始)</button>
              <button id="btnStop" class="btn btn-stop" type="button" disabled>⏹ 结束评测</button>
            </div>
          </div>
        </section>

        <!-- 右侧：乐谱视窗 -->
        <section id="paneScore" class="score-pane">
          <div class="score-header">
            <strong>🎼 乐谱视窗</strong>
            <span>支持滚动查看</span>
          </div>
          <div id="scoreBody" class="score-body">
            <div class="score-empty">未上传乐谱<br /><span style="font-size:12px;color:#444;">点击「3. 乐谱」可临时加载图片</span></div>
          </div>
        </section>
      </div>

      <!-- 底部：演唱画像 -->
      <section id="panePortrait" class="portrait-section">
        <button id="btnTogglePortrait" class="portrait-toggle" type="button">
          <span>🎼 演唱画像 <span id="portraitStudentLabel" style="font-size:12px;color:#777;"></span></span>
          <span id="portraitToggleText" style="color:#0a84ff;">即将展示</span>
        </button>
        <div id="portraitToolbar" class="portrait-toolbar hidden">
          <select id="portraitSelect" class="portrait-select"></select>
        </div>
        <div class="portrait-box">
          <div id="portraitPlaceholder" class="portrait-placeholder">完成演唱后在此显示演唱画像</div>
          <div id="portraitCanvasWrap" class="portrait-canvas-wrap hidden">
            <canvas id="portraitCanvas"></canvas>
          </div>
          <div id="portraitLegend" class="portrait-legend hidden">
            <span>🟢 命中标准音</span>
            <span>🔴 偏离标准音</span>
            <span>🔵 标准旋律</span>
            <span>🟩 容错范围</span>
            <span style="color:#666;">← 可左右滚动查看完整轨迹 →</span>
          </div>
        </div>
      </section>
    </main>
  </div>

  <!-- 移动端底部 Tab -->
  <nav class="mobile-tabs">
    <button class="mobile-tab-btn active" data-tab="main" type="button">🎹<br/>主控台</button>
    <button class="mobile-tab-btn" data-tab="records" type="button">📋<br/>课堂记录</button>
    <button class="mobile-tab-btn" data-tab="score" type="button">🎼<br/>乐谱视窗</button>
  </nav>
</div>

<script id="embedded-song-data" type="application/json">${embeddedJson}</script>
<script>
(function () {
  'use strict';

  const EMBEDDED = JSON.parse(document.getElementById('embedded-song-data').textContent || '{}');
  const CONFIG = EMBEDDED.config || { scrollSpeed: 100, analyzePrecision: 0.05, tolerance: 1.8, minVol: 0.015, voiceVolThreshold: 0.01 };
  const RANK_TIERS = EMBEDDED.rankTiers || [];
  const TITLE_COMMENTS = EMBEDDED.titleComments || {};

  const state = {
    ctx: null,
    analyser: null,
    refBuffer: null,
    accBuffer: null,
    melodyData: [],
    scoreImage: EMBEDDED.scoreImage || null,
    isPlaying: false,
    startTime: 0,
    currentSource: null,
    micStream: null,
    recorder: null,
    chunks: [],
    rafId: null,
    students: [],
    portraitExpanded: true,
    portraitIndex: 0,
    stats: { sampleData: [] }
  };

  // DOM 引用
  const $ = (id) => document.getElementById(id);
  const loadingOverlay = $('loadingOverlay');
  const loadingText = $('loadingText');
  const stageCanvas = $('stageCanvas');
  const portraitCanvas = $('portraitCanvas');
  const portraitCanvasWrap = $('portraitCanvasWrap');

  function setLoading(show, text) {
    if (text) loadingText.textContent = text;
    loadingOverlay.classList.toggle('hidden', !show);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function base64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function getAudioContext() {
    if (!state.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      state.ctx = new AC();
    }
    return state.ctx;
  }

  // ================= 音高与评分核心算法（与在线版完全一致） =================
  function getRMS(buf) {
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    return buf.length > 0 ? Math.sqrt(sum / buf.length) : 0;
  }

  function autoCorrelate(buf, sr) {
    const rms = getRMS(buf);
    if (rms < CONFIG.voiceVolThreshold) return null;
    let size = buf.length;
    let r1 = 0, r2 = size - 1, thres = 0.2;
    for (let i = 0; i < size / 2; i++) { if (Math.abs(buf[i]) < thres) { r1 = i; break; } }
    for (let i = 1; i < size / 2; i++) { if (Math.abs(buf[size - i]) < thres) { r2 = size - i; break; } }
    const sliced = buf.slice(r1, r2);
    size = sliced.length;
    if (size < 2) return null;
    const c = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      let s = 0;
      for (let j = 0; j < size - i; j++) s += sliced[j] * sliced[j + i];
      c[i] = s;
    }
    let d = 0;
    while (d < size - 1 && c[d] > c[d + 1]) d++;
    let maxval = -1, maxpos = -1;
    for (let i = d; i < size; i++) {
      if (c[i] > maxval) { maxval = c[i]; maxpos = i; }
    }
    return maxpos > 0 ? sr / maxpos : null;
  }

  function freqToMidi(f) { return 69 + 12 * Math.log2(f / 440); }
  function getMidiY(midi, h) { return h - ((midi - 45) / 40) * h; }

  function extractMelody(buffer) {
    const data = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const step = Math.floor(sr * CONFIG.analyzePrecision);
    const result = [];
    for (let i = 0; i < data.length; i += step) {
      const slice = data.slice(i, i + 2048);
      const rms = getRMS(slice);
      if (rms > CONFIG.minVol) {
        const freq = autoCorrelate(slice, sr);
        if (freq && freq > 60 && freq < 1100) {
          result.push({ time: i / sr, midi: freqToMidi(freq), vol: rms });
        }
      }
    }
    return result;
  }

  function getRankColor(score) {
    const stops = [
      [0, 255, 107, 107], [55, 255, 69, 58], [62, 255, 159, 10],
      [70, 10, 132, 255], [82, 48, 209, 88], [94, 255, 214, 10], [100, 255, 233, 130]
    ];
    const s = Math.max(0, Math.min(100, score));
    for (let i = 0; i < stops.length - 1; i++) {
      const [s0, r0, g0, b0] = stops[i];
      const [s1, r1, g1, b1] = stops[i + 1];
      if (s >= s0 && s <= s1) {
        const t = (s - s0) / (s1 - s0);
        return 'rgb(' + Math.round(r0 + (r1 - r0) * t) + ', ' + Math.round(g0 + (g1 - g0) * t) + ', ' + Math.round(b0 + (b1 - b0) * t) + ')';
      }
    }
    return 'rgb(255, 233, 130)';
  }

  function getRankInfo(score) {
    const idx = RANK_TIERS.findIndex((t) => score >= t.min);
    const tier = idx >= 0 ? RANK_TIERS[idx] : RANK_TIERS[RANK_TIERS.length - 1];
    const next = idx > 0 ? RANK_TIERS[idx - 1] : undefined;
    return { lv: score, title: tier.title, color: getRankColor(score), nextTitle: next && next.title, nextTitleAt: next && next.min };
  }

  function resampleUniformFrames(samples, bucketSec) {
    if (!samples.length) return [];
    const minT = samples[0].time;
    const buckets = new Map();
    for (const s of samples) {
      const idx = Math.floor((s.time - minT) / bucketSec);
      const prev = buckets.get(idx);
      if (prev) { prev.sum += s.volume; prev.count++; }
      else buckets.set(idx, { sum: s.volume, count: 1, time: minT + idx * bucketSec });
    }
    return Array.from(buckets.keys()).sort((a, b) => a - b).map((k) => {
      const b = buckets.get(k);
      return { time: b.time, volume: b.sum / b.count };
    });
  }

  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  function calculateBalancedScore(rawSampleData, melodyData) {
    const sampleData = rawSampleData.map((s) => Object.assign({}, s));
    const NOTE_WINDOW = 5 / CONFIG.scrollSpeed;
    const voicedSamples = sampleData.filter((s) => s.hasPitch && typeof s.midi === 'number');
    const melTimes = melodyData.map((p) => p.time);

    function findNoteAt(t) {
      if (!melTimes.length) return undefined;
      let lo = 0, hi = melTimes.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (melTimes[mid] < t) lo = mid + 1; else hi = mid;
      }
      let best, bestDist = Infinity;
      for (const idx of [lo, lo - 1]) {
        if (idx >= 0 && idx < melodyData.length) {
          const d = Math.abs(melTimes[idx] - t);
          if (d < bestDist) { bestDist = d; best = melodyData[idx]; }
        }
      }
      return bestDist <= NOTE_WINDOW ? best : undefined;
    }

    let alignedFrames = 0, alignedHits = 0, alignedDiffSum = 0;
    if (voicedSamples.length >= 20 && melodyData.length > 0) {
      let bestOffset = 0, bestHits = -1, bestNoteFrames = -1;
      for (let offset = -4; offset <= 4.0001; offset += 0.05) {
        let hits = 0, noteFrames = 0;
        for (const s of voicedSamples) {
          const note = findNoteAt(s.time - offset);
          if (!note) continue;
          noteFrames++;
          const oct = 12 * Math.round((note.midi - s.midi) / 12);
          if (Math.abs(note.midi - (s.midi + oct)) < CONFIG.tolerance) hits++;
        }
        if (hits > bestHits || (hits === bestHits && noteFrames > bestNoteFrames)) {
          bestHits = hits; bestNoteFrames = noteFrames; bestOffset = offset;
        }
      }
      if (Math.abs(bestOffset) > 0.0001) {
        for (const s of sampleData) s.time -= bestOffset;
      }
      for (const s of voicedSamples) {
        const note = findNoteAt(s.time);
        if (!note) { s.hasNote = false; s.isHit = false; s.pitchDiff = 0; continue; }
        s.hasNote = true;
        alignedFrames++;
        const oct = 12 * Math.round((note.midi - s.midi) / 12);
        const nd = Math.abs(note.midi - (s.midi + oct));
        s.pitchDiff = nd;
        s.isHit = nd < CONFIG.tolerance;
        alignedDiffSum += nd;
        if (s.isHit) alignedHits++;
      }
    }

    const rawAccuracy = alignedFrames > 0 ? alignedHits / alignedFrames : 0;
    const avgDiff = alignedFrames > 0 ? alignedDiffSum / alignedFrames : 0;
    let precisionScore = 12;
    if (avgDiff <= 0.7) precisionScore = 40;
    else if (avgDiff <= 1.0) precisionScore = 36;
    else if (avgDiff <= 1.4) precisionScore = 32;
    else if (avgDiff <= 2.0) precisionScore = 26;
    else if (avgDiff <= 3.0) precisionScore = 20;

    let scorePitch = 30;
    if (alignedFrames >= 10) {
      scorePitch = Math.min(100, Math.max(30, Math.round(rawAccuracy * 60 + precisionScore)));
    }

    const uniformFrames = resampleUniformFrames(sampleData, CONFIG.analyzePrecision);
    const uniformVoicedVol = uniformFrames.filter((f) => f.volume > CONFIG.voiceVolThreshold).map((f) => f.volume);
    if (!uniformVoicedVol.length) return null;

    const voicedDuration = uniformVoicedVol.length * CONFIG.analyzePrecision;
    const refVoicedDuration = melodyData.length * CONFIG.analyzePrecision;
    const completion = refVoicedDuration > 0 ? Math.min(voicedDuration / refVoicedDuration, 1) : 0;

    let rhythmStability = 0, noteAccuracy = 0, articulation = 0;
    if (uniformVoicedVol.length > 10) {
      let volSmoothness = 0;
      for (let i = 1; i < uniformVoicedVol.length; i++) volSmoothness += Math.abs(uniformVoicedVol[i] - uniformVoicedVol[i - 1]);
      volSmoothness /= (uniformVoicedVol.length - 1);

      let attackCount = 0, decayCount = 0, smoothTransitions = 0;
      for (let i = 2; i < uniformVoicedVol.length - 2; i++) {
        const prev = uniformVoicedVol[i - 1], curr = uniformVoicedVol[i], next = uniformVoicedVol[i + 1];
        if (curr > prev * 1.5 && curr > 0.02 && next >= curr * 0.9) attackCount++;
        if (curr < prev * 0.6 && curr < 0.02) decayCount++;
        if (Math.abs(curr - prev) < 0.005 && Math.abs(next - curr) < 0.005) smoothTransitions++;
      }

      if (volSmoothness < 0.003) rhythmStability = 25;
      else if (volSmoothness < 0.005) rhythmStability = 23;
      else if (volSmoothness < 0.008) rhythmStability = 21;
      else if (volSmoothness < 0.012) rhythmStability = 19;
      else if (volSmoothness < 0.018) rhythmStability = 17;
      else if (volSmoothness < 0.025) rhythmStability = 15;
      else rhythmStability = 12;

      if (attackCount > 0 && decayCount > 0) {
        const ratio = Math.min(attackCount / Math.max(decayCount, 1), decayCount / Math.max(attackCount, 1));
        if (ratio > 0.8) noteAccuracy = 20;
        else if (ratio > 0.6) noteAccuracy = 18;
        else if (ratio > 0.4) noteAccuracy = 16;
        else noteAccuracy = 14;
      } else noteAccuracy = 15;

      if (smoothTransitions > uniformVoicedVol.length * 0.3) articulation = 5;
      else if (smoothTransitions > uniformVoicedVol.length * 0.2) articulation = 4;
      else if (smoothTransitions > uniformVoicedVol.length * 0.1) articulation = 3;
      else articulation = 2;
    }

    let completionScore = 5;
    if (completion >= 0.95) completionScore = 50;
    else if (completion >= 0.9) completionScore = 48;
    else if (completion >= 0.85) completionScore = 45;
    else if (completion >= 0.8) completionScore = 42;
    else if (completion >= 0.75) completionScore = 38;
    else if (completion >= 0.7) completionScore = 35;
    else if (completion >= 0.65) completionScore = 30;
    else if (completion >= 0.6) completionScore = 25;
    else if (completion >= 0.55) completionScore = 20;
    else if (completion >= 0.5) completionScore = 15;
    else if (completion >= 0.4) completionScore = 10;

    const scoreRhythm = Math.min(100, completionScore + rhythmStability + noteAccuracy + articulation);

    const volMean = uniformVoicedVol.reduce((a, b) => a + b, 0) / uniformVoicedVol.length;
    const dynamicRange = Math.max(...uniformVoicedVol) - Math.min(...uniformVoicedVol);
    const volStd = Math.sqrt(uniformVoicedVol.reduce((a, b) => a + Math.pow(b - volMean, 2), 0) / uniformVoicedVol.length);

    let pauseCount = 0;
    for (let i = 1; i < uniformFrames.length; i++) {
      if (uniformFrames[i].volume < CONFIG.voiceVolThreshold && uniformFrames[i - 1].volume >= CONFIG.voiceVolThreshold) pauseCount++;
    }
    const pauseRatio = voicedDuration > 0 ? pauseCount / voicedDuration : 0;

    let sustainedFrames = 0, currentSegment = 0;
    for (let i = 0; i < uniformVoicedVol.length; i++) {
      if (uniformVoicedVol[i] > 0.02) { currentSegment++; if (currentSegment >= 5) sustainedFrames++; }
      else currentSegment = 0;
    }
    const sustainRatio = sustainedFrames / uniformVoicedVol.length;

    let volScore = 8;
    if (volMean >= 0.06) volScore = 30; else if (volMean >= 0.045) volScore = 27;
    else if (volMean >= 0.035) volScore = 24; else if (volMean >= 0.025) volScore = 20;
    else if (volMean >= 0.018) volScore = 16; else if (volMean >= 0.012) volScore = 12;

    let dynamicScore = 8;
    if (dynamicRange >= 0.12) dynamicScore = 30; else if (dynamicRange >= 0.09) dynamicScore = 27;
    else if (dynamicRange >= 0.07) dynamicScore = 24; else if (dynamicRange >= 0.05) dynamicScore = 20;
    else if (dynamicRange >= 0.03) dynamicScore = 16; else if (dynamicRange >= 0.02) dynamicScore = 12;

    let smoothnessScore = 7;
    if (pauseRatio < 0.1) smoothnessScore = 25; else if (pauseRatio < 0.3) smoothnessScore = 22;
    else if (pauseRatio < 0.5) smoothnessScore = 19; else if (pauseRatio < 0.8) smoothnessScore = 15;
    else if (pauseRatio < 1.2) smoothnessScore = 11;

    let breathControl = 7;
    if (sustainRatio > 0.6) breathControl = 15; else if (sustainRatio > 0.5) breathControl = 13;
    else if (sustainRatio > 0.4) breathControl = 11; else if (sustainRatio > 0.3) breathControl = 9;

    const scoreEmotion = Math.min(100, Math.max(20, volScore + dynamicScore + smoothnessScore + breathControl));

    let total = Math.round(scorePitch * 0.5 + scoreRhythm * 0.3 + scoreEmotion * 0.2);
    if (completion >= 0.8) {
      if (scorePitch >= 85 && scoreEmotion >= 85) total = Math.max(total, 88);
      if (scorePitch >= 80 && scoreEmotion >= 80) total = Math.max(total, 83);
      if (scoreRhythm >= 80 && total < 78) total = 78;
      if (scoreRhythm >= 70 && total < 73) total = 73;
    } else if (completion >= 0.7) {
      if (scorePitch >= 85 && scoreEmotion >= 85) total = Math.max(total, 82);
      if (scorePitch >= 80 && scoreEmotion >= 80) total = Math.max(total, 77);
      if (scoreRhythm >= 65 && total < 72) total = 72;
    } else if (completion >= 0.5) {
      if (scorePitch >= 80 && scoreEmotion >= 80) total = Math.max(total, 68);
    }

    // 乐句切分与合并（真实秒数）
    const phraseScores = [];
    if (sampleData.length > 20) {
      const phrases = [];
      let currentPhrase = [], inPhrase = false, silenceStart = null;
      const flush = () => {
        if (currentPhrase.length >= 2) {
          const st = currentPhrase[0].time, en = currentPhrase[currentPhrase.length - 1].time;
          if (en - st >= 0.7) phrases.push({ startTime: st, endTime: en, samples: currentPhrase.slice() });
        }
        currentPhrase = [];
      };
      for (const sample of sampleData) {
        if (sample.volume > CONFIG.voiceVolThreshold) {
          if (!inPhrase) flush();
          currentPhrase.push(sample);
          inPhrase = true;
          silenceStart = null;
        } else if (inPhrase) {
          if (silenceStart === null) silenceStart = sample.time;
          if (sample.time - silenceStart >= 0.45) { flush(); inPhrase = false; silenceStart = null; }
        }
      }
      flush();

      const merged = [];
      for (const p of phrases) {
        if (!merged.length) merged.push(p);
        else {
          const last = merged[merged.length - 1];
          if (p.startTime - last.endTime < 0.6) {
            last.endTime = p.endTime;
            last.samples.push(...p.samples);
          } else merged.push(p);
        }
      }

      merged.forEach((phrase, idx) => {
        const ps = phrase.samples;
        const pSamples = ps.filter((s) => s.hasPitch && s.hasNote !== false);
        let pPitch = 40;
        if (pSamples.length > 0) {
          const acc = pSamples.filter((s) => s.isHit).length / pSamples.length;
          const ad = pSamples.reduce((sum, s) => sum + (s.pitchDiff || 0), 0) / pSamples.length;
          let prec = 12;
          if (ad <= 0.7) prec = 40; else if (ad <= 1.0) prec = 36; else if (ad <= 1.4) prec = 32;
          else if (ad <= 2.0) prec = 26; else if (ad <= 3.0) prec = 20;
          pPitch = Math.min(100, Math.max(30, Math.round(acc * 60 + prec)));
        }
        const pu = resampleUniformFrames(ps, CONFIG.analyzePrecision);
        const pv = pu.map((f) => f.volume);
        let pRhythm = 40, pEmotion = 40;
        if (pv.length > 5) {
          let sm = 0;
          for (let j = 1; j < pv.length; j++) sm += Math.abs(pv[j] - pv[j - 1]);
          sm /= (pv.length - 1);
          let stScore = 20;
          if (sm < 0.003) stScore = 50; else if (sm < 0.005) stScore = 45; else if (sm < 0.008) stScore = 40;
          else if (sm < 0.012) stScore = 34; else if (sm < 0.018) stScore = 28;
          const pd = Math.max(...pv) - Math.min(...pv);
          let pdScore = 12;
          if (pd >= 0.05) pdScore = 35; else if (pd >= 0.04) pdScore = 30; else if (pd >= 0.03) pdScore = 25; else if (pd >= 0.02) pdScore = 18;
          pRhythm = Math.min(100, stScore + pdScore + 15);

          const pm = pv.reduce((a, b) => a + b, 0) / pv.length;
          let vS = 8;
          if (pm >= 0.06) vS = 35; else if (pm >= 0.045) vS = 31; else if (pm >= 0.035) vS = 27;
          else if (pm >= 0.025) vS = 22; else if (pm >= 0.018) vS = 17; else if (pm >= 0.012) vS = 12;
          let dS = 10;
          if (pd >= 0.1) dS = 35; else if (pd >= 0.08) dS = 31; else if (pd >= 0.06) dS = 27; else if (pd >= 0.04) dS = 22; else if (pd >= 0.025) dS = 17;
          let pp = 0;
          for (let j = 1; j < pu.length; j++) if (pu[j].volume < CONFIG.voiceVolThreshold && pu[j - 1].volume >= CONFIG.voiceVolThreshold) pp++;
          const ppr = pp / Math.max(pu.length * CONFIG.analyzePrecision, 0.1);
          let sS = 10;
          if (ppr < 0.1) sS = 30; else if (ppr < 0.3) sS = 26; else if (ppr < 0.5) sS = 22; else if (ppr < 0.8) sS = 17;
          pEmotion = Math.min(100, vS + dS + sS);
        }
        const ds = Math.max(0, phrase.startTime);
        phraseScores.push({ id: idx + 1, startTime: ds, endTime: Math.max(ds, phrase.endTime), pitch: pPitch, rhythm: pRhythm, emotion: pEmotion });
      });
    }

    // 评语生成
    const rankInfo = getRankInfo(total);
    const pool = TITLE_COMMENTS[rankInfo.title] || [];
    let cOverall = (pool.length ? pick(pool) : '') + ' 本次总分 ' + total + ' 分（音准 ' + scorePitch + ' · 节奏 ' + scoreRhythm + ' · 情绪 ' + scoreEmotion + '），当前等级 Lv.' + total + '「' + rankInfo.title + '」。';
    if (rankInfo.nextTitle && rankInfo.nextTitleAt !== undefined) {
      cOverall += ' 再得 ' + (rankInfo.nextTitleAt - total) + ' 分即可晋升「' + rankInfo.nextTitle + '」（Lv.' + rankInfo.nextTitleAt + '），继续加油！';
    } else {
      cOverall += ' 已登顶最高荣誉，你就是全场的焦点！';
    }

    let cPitch = scorePitch >= 95 ? '音准极其精准！每个音都落在标准位置！'
      : scorePitch >= 90 ? '音准近乎完美！绝大多数音符精准落位！'
      : scorePitch >= 85 ? '音准非常出色！绝大部分音都准确到位！'
      : scorePitch >= 80 ? '音准优秀！核心音准稳定，个别细节音再精确些更好！'
      : scorePitch >= 75 ? '音准表现良好！大部分音符准确，注意细节会更出色！'
      : scorePitch >= 70 ? '音准中上！大框架准确，注意高音区音准控制！'
      : scorePitch >= 60 ? '音准还在发展中，建议多做音阶跟唱练习！'
      : '音准需要加强，建议一句一句跟着范唱慢速校准！';
    if (avgDiff > 3) cPitch += ' 平均偏差超过3个半音，需要重点练习音程听辨！';
    else if (avgDiff > 1.8) cPitch += ' 注意音准预判和气息稳定！';
    else if (avgDiff < 0.8) cPitch += ' 平均偏差极小，控制达到专业水准！';

    let cRhythm = scoreRhythm >= 90 ? '节奏感极佳！绝大部分节拍精准！'
      : scoreRhythm >= 80 ? '节奏表现优秀！基本跟上音乐骨架！'
      : scoreRhythm >= 70 ? '节奏基本准确！注意保持稳定的速度感！'
      : '节奏有提升空间，建议配合节拍器巩固拍感！';
    if (completion < 0.5) cRhythm += ' 演唱完整度偏低，建议完整唱完每首歌！';
    else if (completion < 0.7) cRhythm += ' 完整度有待提高，跟上音乐的完整进程！';
    if (rhythmStability < 15) cRhythm += ' 节拍波动偏大，注意匀速跟唱！';
    else if (rhythmStability >= 23 && noteAccuracy >= 18 && articulation >= 4) cRhythm += ' 起音收音清晰，节奏基本功扎实！';

    let cEmotion = scoreEmotion >= 90 ? '情感表达出色！声音富有层次与感染力！'
      : scoreEmotion >= 80 ? '情绪表达良好！强弱对比明显，听感舒适！'
      : scoreEmotion >= 70 ? '情绪尚可，可以更自然地流露情感起伏！'
      : '声音略显平淡，尝试放开声音并加强强弱变化！';
    if (volMean < 0.02) cEmotion += ' 整体音量偏小，建议大胆发声！';
    if (dynamicRange < 0.03) cEmotion += ' 动态范围偏小，注意强弱对比！';
    if (pauseRatio > 0.8) cEmotion += ' 停顿较多，注意乐句连贯演唱！';
    else if (pauseRatio < 0.1) cEmotion += ' 声音非常连贯，流畅度极佳！';
    if (sustainRatio < 0.4) cEmotion += ' 长音支撑可继续加强气息训练！';
    else if (sustainRatio > 0.6) cEmotion += ' 气息控制优秀，长音支撑能力强！';
    if (volStd > 0.08) cEmotion += ' 注意保持气息平稳！';

    return {
      total, pitch: scorePitch, rhythm: scoreRhythm, emotion: scoreEmotion,
      rank: 'Lv.' + rankInfo.lv, rankTitle: rankInfo.title, rankColor: rankInfo.color,
      comments: { overall: cOverall, pitch: cPitch, rhythm: cRhythm, emotion: cEmotion },
      phraseScores, alignedSampleData: sampleData
    };
  }

  // ================= 实时绘制 =================
  function drawLoop(preview) {
    if (!preview && !state.isPlaying) return;
    const rect = stageCanvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tw = Math.round(rect.width * dpr);
      const th = Math.round(rect.height * dpr);
      if (stageCanvas.width !== tw || stageCanvas.height !== th) {
        stageCanvas.width = tw;
        stageCanvas.height = th;
      }
    }
    const ctx = stageCanvas.getContext('2d');
    if (!ctx) return;
    const w = stageCanvas.width, h = stageCanvas.height;
    const now = (!preview && state.ctx) ? (state.ctx.currentTime - state.startTime) : 0;

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    if (!preview && state.analyser) {
      const wave = new Uint8Array(state.analyser.frequencyBinCount);
      state.analyser.getByteTimeDomainData(wave);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(10, 132, 255, 0.32)';
      ctx.beginPath();
      const slice = w / wave.length;
      let x = 0;
      for (let i = 0; i < wave.length; i += 4) {
        const y = (wave[i] / 128.0) * h * 0.8;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        x += slice * 4;
      }
      ctx.stroke();
    }

    const centerX = w / 3;
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    let currentNote;
    for (let i = 0; i < state.melodyData.length; i++) {
      const p = state.melodyData[i];
      const x = centerX + (p.time - now) * CONFIG.scrollSpeed;
      if (x > -10 && x < w) {
        const y = getMidiY(p.midi, h);
        ctx.fillRect(x, y - 3, 4, 6);
        if (Math.abs(x - centerX) < 5) currentNote = p;
      }
    }

    if (!preview && state.analyser && state.ctx) {
      const buf = new Float32Array(2048);
      state.analyser.getFloatTimeDomainData(buf);
      const rms = getRMS(buf);
      const freq = autoCorrelate(buf, state.ctx.sampleRate);
      if (rms > CONFIG.voiceVolThreshold && freq && freq > 60) {
        const userMidi = freqToMidi(freq);
        let displayMidi = userMidi, isHit = false, pitchDiff = 0;
        if (currentNote) {
          const diff = currentNote.midi - userMidi;
          const oct = 12 * Math.round(diff / 12);
          const nd = Math.abs(currentNote.midi - (userMidi + oct));
          pitchDiff = nd;
          displayMidi = userMidi + oct;
          if (nd < CONFIG.tolerance) {
            isHit = true;
            $('realtimeScore').textContent = '✨';
            if (nd < 1.0) displayMidi = currentNote.midi;
          } else {
            $('realtimeScore').textContent = diff > 0 ? '📉' : '📈';
          }
        }
        const y = getMidiY(displayMidi, h);
        ctx.beginPath();
        ctx.arc(centerX, y, 8, 0, Math.PI * 2);
        ctx.fillStyle = isHit ? '#30d158' : '#ff453a';
        ctx.fill();
        state.stats.sampleData.push({ time: now, volume: rms, hasPitch: true, isHit, pitchDiff, midi: userMidi });
      } else {
        if (rms > CONFIG.voiceVolThreshold) $('realtimeScore').textContent = '...';
        state.stats.sampleData.push({ time: now, volume: rms, hasPitch: false, isHit: false });
      }
    }

    ctx.beginPath();
    ctx.moveTo(centerX, 0);
    ctx.lineTo(centerX, h);
    ctx.strokeStyle = '#fff';
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (state.isPlaying) {
      state.rafId = requestAnimationFrame(() => drawLoop(false));
    }
  }

  // ================= 演唱画像渲染 =================
  function midiToNoteName(midi) {
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    return names[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
  }

  function renderPortrait() {
    const hasData = state.students.length > 0;
    const stu = hasData ? state.students[state.portraitIndex] || state.students[0] : null;
    $('portraitStudentLabel').textContent = stu ? ('（' + stu.name + '）') : '';
    $('portraitToggleText').textContent = !hasData ? '即将展示' : (state.portraitExpanded ? '▲ 收起' : '▼ 展开');
    $('portraitToolbar').classList.toggle('hidden', !hasData);

    const sel = $('portraitSelect');
    sel.innerHTML = state.students.map((s, i) => '<option value="' + i + '"' + (i === state.portraitIndex ? ' selected' : '') + '>' + escapeHtml(s.name) + '（' + s.total + '分）</option>').join('');

    if (!hasData || !state.portraitExpanded) {
      $('portraitPlaceholder').classList.remove('hidden');
      $('portraitPlaceholder').textContent = hasData ? '点击「▼ 展开」查看演唱画像' : '完成演唱后在此显示演唱画像';
      portraitCanvasWrap.classList.add('hidden');
      $('portraitLegend').classList.add('hidden');
      return;
    }

    $('portraitPlaceholder').classList.add('hidden');
    portraitCanvasWrap.classList.remove('hidden');
    $('portraitLegend').classList.remove('hidden');

    const sampleData = stu.sampleData || [];
    const melodyData = state.melodyData || [];
    if (!sampleData.length) return;

    const allTimes = [...sampleData.map((s) => s.time), ...melodyData.map((m) => m.time)];
    const allMidis = [...sampleData.filter((s) => typeof s.midi === 'number').map((s) => s.midi), ...melodyData.map((m) => m.midi)];
    if (!allTimes.length || !allMidis.length) return;

    const minTime = Math.min(...allTimes), maxTime = Math.max(...allTimes);
    const timeRange = maxTime - minTime || 1;
    const minMidi = Math.min(...allMidis) - 1, maxMidi = Math.max(...allMidis) + 1;
    const midiRange = maxMidi - minMidi || 1;

    const width = Math.min(5400, Math.max(800, maxTime * 50));
    const height = Math.max(200, portraitCanvasWrap.clientHeight || 220);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    portraitCanvas.width = width * dpr;
    portraitCanvas.height = height * dpr;
    portraitCanvas.style.width = width + 'px';
    portraitCanvas.style.height = height + 'px';

    const ctx = portraitCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, width, height);

    const pad = { top: 28, right: 20, bottom: 36, left: 56 };
    const pw = width - pad.left - pad.right;
    const ph = height - pad.top - pad.bottom;
    const t2x = (t) => pad.left + ((t - minTime) / timeRange) * pw;
    const m2y = (m) => pad.top + ph - ((m - minMidi) / midiRange) * ph;

    ctx.strokeStyle = '#333';
    ctx.lineWidth = 0.5;
    const gridInt = Math.max(1, Math.ceil(midiRange / (ph / 10)));
    for (let m = Math.ceil(minMidi); m <= maxMidi; m += gridInt) {
      const y = m2y(m);
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(width - pad.right, y); ctx.stroke();
    }
    ctx.fillStyle = '#888';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'right';
    const labelInt = Math.max(1, Math.ceil(midiRange / Math.max(1, Math.floor(ph / 20))));
    for (let m = Math.ceil(minMidi); m <= maxMidi; m += labelInt) {
      ctx.fillText(midiToNoteName(m), pad.left - 8, m2y(m) + 4);
    }
    const tStep = timeRange > 120 ? 30 : timeRange > 60 ? 15 : timeRange > 30 ? 10 : timeRange > 10 ? 5 : 2;
    ctx.textAlign = 'center';
    for (let t = Math.ceil(minTime / tStep) * tStep; t <= maxTime; t += tStep) {
      const x = t2x(t);
      ctx.beginPath(); ctx.moveTo(x, pad.top); ctx.lineTo(x, height - pad.bottom); ctx.stroke();
      ctx.fillText(t + 's', x, height - pad.bottom + 16);
    }

    // 容错带
    ctx.fillStyle = 'rgba(48, 209, 88, 0.1)';
    for (let i = 0; i < melodyData.length - 1; i++) {
      const m1 = melodyData[i], m2 = melodyData[i + 1];
      const x1 = t2x(m1.time), x2 = t2x(m2.time);
      const yTop = m2y(m1.midi + CONFIG.tolerance), yBot = m2y(m1.midi - CONFIG.tolerance);
      ctx.fillRect(x1, yTop, x2 - x1, yBot - yTop);
    }

    // 标准旋律
    ctx.strokeStyle = '#007aff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    melodyData.forEach((p, i) => {
      const x = t2x(p.time), y = m2y(p.midi);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // 学生轨迹
    ctx.lineWidth = 2;
    for (let i = 0; i < sampleData.length - 1; i++) {
      const s1 = sampleData[i], s2 = sampleData[i + 1];
      if (!s1.midi || !s2.midi) continue;
      ctx.strokeStyle = s1.isHit ? '#30d158' : '#ff453a';
      ctx.beginPath(); ctx.moveTo(t2x(s1.time), m2y(s1.midi)); ctx.lineTo(t2x(s2.time), m2y(s2.midi)); ctx.stroke();
    }
    for (const s of sampleData) {
      if (!s.midi) continue;
      ctx.fillStyle = s.isHit ? '#30d158' : '#ff453a';
      ctx.beginPath(); ctx.arc(t2x(s.time), m2y(s.midi), 3.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  // ================= UI 渲染 =================
  function updateUI() {
    const count = state.students.length;
    $('studentCount').textContent = count + ' / 4';
    $('currentStudentHint').textContent = state.refBuffer
      ? (count >= 4 ? '本轮已完成 4 位同学' : '当前: 第 ' + (count + 1) + ' 位同学')
      : '等待干声';

    $('slotRef').classList.toggle('loaded', !!state.refBuffer);
    $('iconRef').textContent = state.refBuffer ? '✅' : '🗣️';
    $('labelRef').textContent = state.refBuffer ? '干声已就绪' : '1. 干声(必选)';

    $('slotAcc').classList.toggle('loaded', !!state.accBuffer);
    $('iconAcc').textContent = state.accBuffer ? '✅' : '🎼';
    $('labelAcc').textContent = state.accBuffer ? '伴奏已就绪' : '2. 伴奏(可选)';

    $('slotScore').classList.toggle('loaded', !!state.scoreImage);
    $('iconScore').textContent = state.scoreImage ? '✅' : '📄';
    $('labelScore').textContent = state.scoreImage ? '乐谱已加载' : '3. 乐谱(可选)';

    $('btnStart').disabled = !state.refBuffer || count >= 4 || state.isPlaying;
    $('btnStart').textContent = count >= 4 ? '✅ 本轮已满 4 位（可重置）' : ('🎙️ 第 ' + (count + 1) + ' 位同学 (开始)');
    $('btnStop').disabled = !state.isPlaying;

    const scoreBody = $('scoreBody');
    if (state.scoreImage) {
      scoreBody.innerHTML = '<img src="' + state.scoreImage + '" alt="乐谱" />';
    } else {
      scoreBody.innerHTML = '<div class="score-empty">未上传乐谱<br /><span style="font-size:12px;color:#444;">点击「3. 乐谱」可临时加载图片</span></div>';
    }

    const listEl = $('studentList');
    if (!count) {
      listEl.innerHTML = '<div class="empty-tip">暂无记录<br />请点击右侧「开始」进行评测</div>';
    } else {
      listEl.innerHTML = state.students.map((s) => {
        const phrasesHtml = (s.phraseScores && s.phraseScores.length)
          ? '<div class="phrase-details"><div class="phrase-details-header"><span>📊 歌曲得分明细</span><span>共 ' + s.phraseScores.length + ' 个片段</span></div><div class="phrase-details-content">' +
            s.phraseScores.map((ph) => {
              const cls = (v) => v >= 90 ? 'score-high' : v >= 80 ? 'score-good' : 'score-low';
              return '<div class="phrase-item"><div class="phrase-time-badge">' + ph.startTime.toFixed(1) + 's-' + ph.endTime.toFixed(1) + 's</div><div class="phrase-scores">' +
                '<div class="phrase-score-item"><span class="phrase-label">🎵 音准</span><span class="' + cls(ph.pitch) + '">' + Math.round(ph.pitch) + '</span></div>' +
                '<div class="phrase-score-item"><span class="phrase-label">🥁 节奏</span><span class="' + cls(ph.rhythm) + '">' + Math.round(ph.rhythm) + '</span></div>' +
                '<div class="phrase-score-item"><span class="phrase-label">❤️ 情绪</span><span class="' + cls(ph.emotion) + '">' + Math.round(ph.emotion) + '</span></div>' +
                '</div></div>';
            }).join('') + '</div></div>'
          : '';
        return '<div class="student-card" style="border-left-color:' + s.rankColor + '">' +
          '<div class="card-top"><div class="stu-name">' + escapeHtml(s.name) +
          '<span class="rank-badge" style="background:' + s.rankColor + '">' + escapeHtml(s.rank) + '</span>' +
          '<span class="rank-title" style="color:' + s.rankColor + '">' + escapeHtml(s.rankTitle) + '</span></div>' +
          '<div class="stu-total" style="color:' + s.rankColor + '">' + s.total + '</div></div>' +
          '<div class="dim-bars">' +
          '<div class="dim-row"><span class="dim-label">音准</span><div class="dim-track"><div class="dim-fill" style="width:' + s.pitch + '%;background:#30d158"></div></div><span class="dim-score">' + s.pitch + '</span></div>' +
          '<div class="dim-row"><span class="dim-label">节奏</span><div class="dim-track"><div class="dim-fill" style="width:' + s.rhythm + '%;background:#0a84ff"></div></div><span class="dim-score">' + s.rhythm + '</span></div>' +
          '<div class="dim-row"><span class="dim-label">情绪</span><div class="dim-track"><div class="dim-fill" style="width:' + s.emotion + '%;background:#ffd60a"></div></div><span class="dim-score">' + s.emotion + '</span></div>' +
          '</div>' +
          '<div class="pro-comment">' +
          '<div class="comment-item"><span class="c-label">🏆 总评:</span><span>' + escapeHtml(s.comments.overall) + '</span></div>' +
          '<div class="comment-item"><span class="c-label">🎵 音准:</span><span>' + escapeHtml(s.comments.pitch) + '</span></div>' +
          '<div class="comment-item"><span class="c-label">🥁 节奏:</span><span>' + escapeHtml(s.comments.rhythm) + '</span></div>' +
          '<div class="comment-item"><span class="c-label">❤️ 情绪:</span><span>' + escapeHtml(s.comments.emotion) + '</span></div>' +
          '</div>' + phrasesHtml +
          (s.audioUrl ? '<audio controls src="' + s.audioUrl + '"></audio>' : '') +
          '</div>';
      }).join('');
    }
    renderPortrait();
  }

  // ================= 评测控制 =================
  function stopMicTracks() {
    if (state.micStream) {
      state.micStream.getTracks().forEach((t) => t.stop());
      state.micStream = null;
    }
  }

  async function startSession() {
    if (state.isPlaying || state.students.length >= 4 || !state.refBuffer) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('micWarningBanner').classList.remove('hidden');
      alert('当前浏览器不支持在本地文件模式下调用麦克风，请改用 Chrome 或 Edge 浏览器打开本文件。');
      return;
    }

    const ctx = getAudioContext();
    if (ctx.state === 'suspended') await ctx.resume();

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      console.error('麦克风启动失败:', err);
      alert('麦克风权限获取失败，请在浏览器弹窗中点击「允许」后重试。');
      return;
    }

    const micSource = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    micSource.connect(analyser);

    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    recorder.start();

    const source = ctx.createBufferSource();
    source.buffer = state.accBuffer || state.refBuffer;
    source.connect(ctx.destination);
    source.start(0);

    state.micStream = stream;
    state.analyser = analyser;
    state.recorder = recorder;
    state.chunks = chunks;
    state.currentSource = source;
    state.startTime = ctx.currentTime;
    state.isPlaying = true;
    state.stats = { sampleData: [] };

    $('realtimeStatus').textContent = 'Recording...';
    $('realtimeScore').textContent = '--';
    source.onended = stopSession;
    updateUI();
    drawLoop(false);
  }

  function stopSession() {
    if (!state.isPlaying) return;
    state.isPlaying = false;
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
    if (state.currentSource) {
      try { state.currentSource.onended = null; state.currentSource.stop(); } catch {}
      state.currentSource = null;
    }
    const rec = state.recorder;
    const capturedSamples = state.stats.sampleData.slice();
    if (rec && rec.state !== 'inactive') {
      rec.onstop = () => {
        stopMicTracks();
        const blob = new Blob(state.chunks, { type: rec.mimeType || 'audio/webm' });
        const result = calculateBalancedScore(capturedSamples, state.melodyData);
        $('realtimeStatus').textContent = 'Finished';
        if (result) {
          const name = '同学 ' + String.fromCharCode(65 + state.students.length);
          const audioUrl = URL.createObjectURL(blob);
          state.students.unshift(Object.assign({ name, audioUrl, sampleData: result.alignedSampleData }, result));
          state.portraitIndex = 0;
          state.portraitExpanded = true;
        } else {
          alert('未检测到有效演唱声音，请检查麦克风输入后重试。');
        }
        updateUI();
        drawLoop(true);
      };
      rec.stop();
    } else {
      stopMicTracks();
      updateUI();
    }
  }

  function resetClassroom() {
    if (state.isPlaying) stopSession();
    if (!confirm('确定要清空当前课堂记录吗？')) return;
    state.students.forEach((s) => { if (s.audioUrl) URL.revokeObjectURL(s.audioUrl); });
    state.students = [];
    state.portraitIndex = 0;
    $('realtimeScore').textContent = '--';
    $('realtimeStatus').textContent = 'Ready';
    updateUI();
  }

  async function handleLocalAudioFile(file, type) {
    if (!file) return;
    setLoading(true, '正在本地解析音频...');
    try {
      const ctx = getAudioContext();
      const ab = await file.arrayBuffer();
      const buffer = await ctx.decodeAudioData(ab);
      if (type === 'ref') {
        state.refBuffer = buffer;
        state.melodyData = extractMelody(buffer);
      } else {
        state.accBuffer = buffer;
      }
      updateUI();
      drawLoop(true);
    } catch (e) {
      console.error(e);
      alert('音频解析失败，请确认文件格式正确。');
    } finally {
      setLoading(false);
    }
  }

  // 事件绑定
  $('btnStart').addEventListener('click', startSession);
  $('btnStop').addEventListener('click', stopSession);
  $('btnReset').addEventListener('click', resetClassroom);
  $('dismissMicWarn').addEventListener('click', () => $('micWarningBanner').classList.add('hidden'));
  $('btnTogglePortrait').addEventListener('click', () => { state.portraitExpanded = !state.portraitExpanded; renderPortrait(); });
  $('portraitSelect').addEventListener('change', (e) => { state.portraitIndex = Number(e.target.value); renderPortrait(); });

  $('slotRef').addEventListener('click', () => $('inputRef').click());
  $('slotAcc').addEventListener('click', () => $('inputAcc').click());
  $('slotScore').addEventListener('click', () => $('inputScore').click());
  $('inputRef').addEventListener('change', (e) => { handleLocalAudioFile(e.target.files[0], 'ref'); e.target.value = ''; });
  $('inputAcc').addEventListener('change', (e) => { handleLocalAudioFile(e.target.files[0], 'acc'); e.target.value = ''; });
  $('inputScore').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => { state.scoreImage = ev.target.result; updateUI(); };
    reader.readAsDataURL(file);
    e.target.value = '';
  });

  // 移动端 Tab
  document.querySelectorAll('.mobile-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.mobile-tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      $('paneMain').classList.toggle('mobile-hide', tab !== 'main');
      $('panePortrait').classList.toggle('mobile-hide', tab !== 'main');
      $('paneRecords').classList.toggle('mobile-hide', tab !== 'records');
      $('paneScore').classList.toggle('mobile-hide', tab !== 'score');
      if (tab === 'main') { drawLoop(!state.isPlaying); renderPortrait(); }
    });
  });

  window.addEventListener('resize', () => {
    drawLoop(!state.isPlaying);
    renderPortrait();
  });
  window.addEventListener('beforeunload', stopMicTracks);

  // ================= 启动加载内嵌资源 =================
  async function bootstrap() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('micWarningBanner').classList.remove('hidden');
    }

    if (window.innerWidth <= 900) {
      $('paneRecords').classList.add('mobile-hide');
      $('paneScore').classList.add('mobile-hide');
    }

    try {
      const ctx = getAudioContext();
      if (EMBEDDED.melody && Array.isArray(EMBEDDED.melody)) {
        state.melodyData = EMBEDDED.melody.map((m) => ({ time: m[0], midi: m[1], vol: m[2] }));
      }
      if (EMBEDDED.refAudio && EMBEDDED.refAudio.base64) {
        setLoading(true, '正在解码离线范唱干声...');
        const ab = base64ToArrayBuffer(EMBEDDED.refAudio.base64);
        state.refBuffer = await ctx.decodeAudioData(ab);
        if (!state.melodyData.length) {
          state.melodyData = extractMelody(state.refBuffer);
        }
      }
      if (EMBEDDED.accAudio && EMBEDDED.accAudio.base64) {
        setLoading(true, '正在解码离线伴奏音频...');
        const ab = base64ToArrayBuffer(EMBEDDED.accAudio.base64);
        state.accBuffer = await ctx.decodeAudioData(ab);
      }
      updateUI();
      setTimeout(() => drawLoop(true), 80);
    } catch (err) {
      console.error('初始化离线资源失败:', err);
      alert('离线音频初始化失败，请点击上方槽位手动重新加载音频。');
      updateUI();
    } finally {
      setLoading(false);
    }
  }

  bootstrap();
})();
</script>
</body>
</html>`;
}

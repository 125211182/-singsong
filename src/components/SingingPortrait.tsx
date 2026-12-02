'use client';

import { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import type { MelodyPoint, SampleData } from '@/lib/audio-analysis';
import {
  analyzePortraitData,
  formatMidiLabel,
  isNaturalNote,
  midiToNoteName,
  midiToSolfege,
  type DiagnosticIssue,
} from '@/lib/portrait-analysis';

interface SingingPortraitProps {
  sampleData: SampleData[];
  melodyData: MelodyPoint[];
  tolerance: number;
  studentName: string;
  refBuffer?: AudioBuffer | null;
  studentAudioUrl?: string;
  timeOffset?: number;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

interface HoverInspect {
  time: number;
  xClient: number;
  refMidi?: number;
  studentMidi?: number;
  signedDiff?: number;
  status: 'hit' | 'high' | 'low' | 'missed' | 'free';
}

const AXIS_WIDTH = 62;
const PADDING = { top: 16, right: 24, bottom: 28, left: 12 };

export default function SingingPortrait({
  sampleData,
  melodyData,
  tolerance,
  refBuffer,
  studentAudioUrl,
  timeOffset = 0,
  isFullscreen = false,
  onToggleFullscreen,
}: SingingPortraitProps) {
  const axisCanvasRef = useRef<HTMLCanvasElement>(null);
  const plotCanvasRef = useRef<HTMLCanvasElement>(null);
  const scrollWrapRef = useRef<HTMLDivElement>(null);
  const snippetAudioRef = useRef<HTMLAudioElement | null>(null);
  const snippetAudioCtxRef = useRef<AudioContext | null>(null);
  const snippetSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const snippetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [containerHeight, setContainerHeight] = useState(240);
  const [containerWidth, setContainerWidth] = useState(800);
  const [labelMode, setLabelMode] = useState<'solfege' | 'note'>('solfege');
  const [fitMode, setFitMode] = useState<'scroll' | 'fit'>('scroll');
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [playingKind, setPlayingKind] = useState<'ref' | 'student' | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverInspect | null>(null);

  const analysis = useMemo(
    () => analyzePortraitData(sampleData, melodyData, tolerance),
    [sampleData, melodyData, tolerance]
  );

  const selectedIssue = useMemo(
    () => analysis.issues.find((i) => i.id === selectedIssueId) || null,
    [analysis.issues, selectedIssueId]
  );

  // 切换学生或数据更新时清理选中和播放
  const stopSnippetPlayback = useCallback(() => {
    if (snippetTimerRef.current) {
      clearTimeout(snippetTimerRef.current);
      snippetTimerRef.current = null;
    }
    if (snippetSourceRef.current) {
      try {
        snippetSourceRef.current.onended = null;
        snippetSourceRef.current.stop();
      } catch {
        // ignore
      }
      snippetSourceRef.current = null;
    }
    if (snippetAudioRef.current) {
      snippetAudioRef.current.pause();
      snippetAudioRef.current = null;
    }
    setPlayingKind(null);
  }, []);

  useEffect(() => {
    return () => {
      stopSnippetPlayback();
      if (snippetAudioCtxRef.current) {
        snippetAudioCtxRef.current.close().catch(() => {});
        snippetAudioCtxRef.current = null;
      }
    };
  }, [stopSnippetPlayback]);

  // 监听容器宽高（自动填满所在区域 + 兼容无 ResizeObserver 的旧内核）
  useEffect(() => {
    const el = scrollWrapRef.current;
    if (!el) return;

    const updateSize = () => {
      if (el.clientHeight > 0) setContainerHeight(el.clientHeight);
      if (el.clientWidth > 0) setContainerWidth(el.clientWidth);
    };

    const rafId = requestAnimationFrame(updateSize);
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => {
        cancelAnimationFrame(rafId);
        observer.disconnect();
      };
    }

    window.addEventListener('resize', updateSize);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  // 画布宽度：支持「舒展滚动（60px/秒，上限5400防老核显纹理上限）」与「全曲适配」
  const timeRange = Math.max(1, analysis.maxTime - analysis.minTime);
  const plotCanvasWidth = useMemo(() => {
    if (fitMode === 'fit') {
      return Math.max(320, containerWidth);
    }
    const desired = Math.max(containerWidth, timeRange * 60 + PADDING.left + PADDING.right);
    return Math.min(5400, Math.round(desired));
  }, [fitMode, containerWidth, timeRange]);

  const timeToX = useCallback(
    (time: number) => {
      const pw = plotCanvasWidth - PADDING.left - PADDING.right;
      return PADDING.left + ((time - analysis.minTime) / timeRange) * pw;
    },
    [plotCanvasWidth, analysis.minTime, timeRange]
  );

  // 点击重点错音胶囊：选中并平滑滚动居中定位
  const handleSelectIssue = (issue: DiagnosticIssue) => {
    stopSnippetPlayback();
    if (selectedIssueId === issue.id) {
      setSelectedIssueId(null);
      return;
    }
    setSelectedIssueId(issue.id);
    const wrap = scrollWrapRef.current;
    if (wrap && fitMode === 'scroll') {
      const midTime = (issue.startTime + issue.endTime) / 2;
      const targetX = timeToX(midTime);
      const scrollLeft = Math.max(0, targetX - wrap.clientWidth / 2);
      wrap.scrollTo({ left: scrollLeft, behavior: 'smooth' });
    }
  };

  // 局部对比回放：范唱原声
  const handlePlayRefSnippet = async (issue: DiagnosticIssue) => {
    if (!refBuffer) return;
    stopSnippetPlayback();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = snippetAudioCtxRef.current || new AudioCtx();
      snippetAudioCtxRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();

      const startSec = Math.max(0, issue.startTime - 0.3);
      const durationSec = Math.min(
        Math.max(0.8, issue.endTime - issue.startTime + 0.7),
        Math.max(0.5, refBuffer.duration - startSec)
      );
      const source = ctx.createBufferSource();
      source.buffer = refBuffer;
      source.connect(ctx.destination);
      source.onended = () => setPlayingKind(null);
      source.start(0, startSec, durationSec);
      snippetSourceRef.current = source;
      setPlayingKind('ref');
    } catch (err) {
      console.error('Ref snippet playback failed:', err);
      setPlayingKind(null);
    }
  };

  // 局部对比回放：学生录音
  const handlePlayStudentSnippet = (issue: DiagnosticIssue) => {
    if (!studentAudioUrl) return;
    stopSnippetPlayback();
    try {
      const audio = new Audio(studentAudioUrl);
      const startSec = Math.max(0, issue.startTime + timeOffset - 0.3);
      const durationMs = Math.max(900, (issue.endTime - issue.startTime + 0.7) * 1000);
      snippetAudioRef.current = audio;

      const startPlay = () => {
        try {
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            audio.currentTime = Math.min(startSec, Math.max(0, audio.duration - 0.5));
          } else {
            audio.currentTime = startSec;
          }
        } catch {
          // ignore seek errors on streaming webm
        }
        audio
          .play()
          .then(() => {
            setPlayingKind('student');
            snippetTimerRef.current = setTimeout(() => {
              stopSnippetPlayback();
            }, durationMs);
          })
          .catch(() => setPlayingKind(null));
      };

      audio.onended = () => stopSnippetPlayback();
      if (audio.readyState >= 1) startPlay();
      else audio.addEventListener('loadedmetadata', startPlay, { once: true });
    } catch {
      setPlayingKind(null);
    }
  };

  // ================= 绘制左侧固定音高标尺 + 右侧滚动旋律画布 =================
  useEffect(() => {
    const axisCanvas = axisCanvasRef.current;
    const plotCanvas = plotCanvasRef.current;
    if (!axisCanvas || !plotCanvas) return;

    const axisCtx = axisCanvas.getContext('2d');
    const ctx = plotCanvas.getContext('2d');
    if (!axisCtx || !ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const height = Math.max(150, containerHeight);
    const width = plotCanvasWidth;
    const plotHeight = height - PADDING.top - PADDING.bottom;
    const midiRange = Math.max(1, analysis.maxMidi - analysis.minMidi);

    const clampMidi = (m: number) => Math.max(analysis.minMidi, Math.min(analysis.maxMidi, m));
    const midiToY = (midi: number) =>
      PADDING.top + plotHeight - ((clampMidi(midi) - analysis.minMidi) / midiRange) * plotHeight;

    // --- 1. 绘制左侧固定音高轴 ---
    axisCanvas.width = Math.round(AXIS_WIDTH * dpr);
    axisCanvas.height = Math.round(height * dpr);
    axisCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    axisCtx.fillStyle = '#18181b';
    axisCtx.fillRect(0, 0, AXIS_WIDTH, height);

    // 右侧分隔线
    axisCtx.strokeStyle = '#333';
    axisCtx.lineWidth = 1;
    axisCtx.beginPath();
    axisCtx.moveTo(AXIS_WIDTH - 0.5, 0);
    axisCtx.lineTo(AXIS_WIDTH - 0.5, height);
    axisCtx.stroke();

    const minLabelSpacing = 18;
    const maxLabels = Math.max(2, Math.floor(plotHeight / minLabelSpacing));
    const labelStep = Math.max(1, Math.ceil(midiRange / maxLabels));

    axisCtx.textAlign = 'right';
    for (let midi = Math.ceil(analysis.minMidi); midi <= analysis.maxMidi; midi++) {
      const natural = isNaturalNote(midi);
      const showLabel =
        labelStep === 1 ? natural || midi % 2 === 0 : (midi - Math.ceil(analysis.minMidi)) % labelStep === 0;
      if (!showLabel) continue;
      const y = midiToY(midi);
      axisCtx.fillStyle = natural ? '#c4c4cc' : '#5e5e66';
      axisCtx.font = natural ? '600 10px sans-serif' : '10px sans-serif';
      axisCtx.fillText(formatMidiLabel(midi, labelMode), AXIS_WIDTH - 7, y + 3.5);
    }

    // --- 2. 绘制右侧可滚动旋律图 ---
    plotCanvas.width = Math.round(width * dpr);
    plotCanvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#161618';
    ctx.fillRect(0, 0, width, height);

    // 水平音高网格（自然音稍亮，半音极淡）
    for (let midi = Math.ceil(analysis.minMidi); midi <= analysis.maxMidi; midi++) {
      const y = midiToY(midi);
      ctx.strokeStyle = isNaturalNote(midi) ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.025)';
      ctx.lineWidth = isNaturalNote(midi) ? 0.8 : 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // 垂直时间网格 + 时间刻度
    const timeStep =
      timeRange > 120 ? 15 : timeRange > 60 ? 10 : timeRange > 25 ? 5 : timeRange > 10 ? 2 : 1;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    for (
      let t = Math.ceil(analysis.minTime / timeStep) * timeStep;
      t <= analysis.maxTime;
      t += timeStep
    ) {
      const x = timeToX(t);
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x, PADDING.top);
      ctx.lineTo(x, height - PADDING.bottom);
      ctx.stroke();

      ctx.fillStyle = '#7c7c84';
      ctx.fillText(`${t}s`, x, height - 10);
    }

    // 漏唱区域（淡灰虚线框 + 顶部「漏唱」标签）
    for (const region of analysis.missedRegions) {
      const x1 = timeToX(region.startTime);
      const x2 = timeToX(region.endTime);
      const boxW = Math.max(8, x2 - x1);
      ctx.fillStyle = 'rgba(142, 142, 147, 0.13)';
      ctx.fillRect(x1, PADDING.top, boxW, plotHeight);

      ctx.save();
      ctx.strokeStyle = 'rgba(174, 174, 178, 0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(x1 + 0.5, PADDING.top + 0.5, boxW - 1, plotHeight - 1);
      ctx.restore();

      if (boxW >= 30) {
        ctx.fillStyle = 'rgba(174, 174, 178, 0.85)';
        ctx.font = '600 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('漏唱', x1 + boxW / 2, PADDING.top + 13);
      }
    }

    // 选中错音区高亮聚光灯
    if (selectedIssue) {
      const sx1 = timeToX(selectedIssue.startTime);
      const sx2 = timeToX(selectedIssue.endTime);
      const sw = Math.max(14, sx2 - sx1);
      ctx.fillStyle = 'rgba(255, 214, 10, 0.13)';
      ctx.fillRect(sx1, PADDING.top, sw, plotHeight);
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 214, 10, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(sx1 + 0.5, PADDING.top + 0.5, sw - 1, plotHeight - 1);
      ctx.restore();
    }

    // 标准旋律容错带（停顿 > 0.25s 主动断段，不再横跨连接！）
    ctx.fillStyle = 'rgba(48, 209, 88, 0.10)';
    for (let i = 0; i < melodyData.length - 1; i++) {
      const m1 = melodyData[i];
      const m2 = melodyData[i + 1];
      if (m2.time - m1.time > 0.25) continue;
      const x1 = timeToX(m1.time);
      const x2 = timeToX(m2.time);
      const y1Top = midiToY(m1.midi + tolerance);
      const y1Bot = midiToY(m1.midi - tolerance);
      const y2Top = midiToY(m2.midi + tolerance);
      const y2Bot = midiToY(m2.midi - tolerance);

      ctx.beginPath();
      ctx.moveTo(x1, y1Top);
      ctx.lineTo(x2, y2Top);
      ctx.lineTo(x2, y2Bot);
      ctx.lineTo(x1, y1Bot);
      ctx.closePath();
      ctx.fill();
    }

    // 偏高/偏低偏差阴影带（直观连接学生轨迹与标准旋律）
    for (let i = 0; i < analysis.points.length - 1; i++) {
      const p1 = analysis.points[i];
      const p2 = analysis.points[i + 1];
      if (p2.time - p1.time > 0.22) continue;
      if (
        (p1.status === 'high' || p1.status === 'low') &&
        p1.status === p2.status &&
        typeof p1.refMidi === 'number' &&
        typeof p2.refMidi === 'number'
      ) {
        const x1 = timeToX(p1.time);
        const x2 = timeToX(p2.time);
        ctx.fillStyle =
          p1.status === 'high' ? 'rgba(255, 159, 10, 0.26)' : 'rgba(255, 55, 95, 0.26)';
        ctx.beginPath();
        ctx.moveTo(x1, midiToY(p1.displayMidi));
        ctx.lineTo(x2, midiToY(p2.displayMidi));
        ctx.lineTo(x2, midiToY(p2.refMidi));
        ctx.lineTo(x1, midiToY(p1.refMidi));
        ctx.closePath();
        ctx.fill();
      }
    }

    // 标准旋律蓝色折线（停顿 > 0.25s 主动断线）
    ctx.strokeStyle = '#0a84ff';
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < melodyData.length; i++) {
      const p = melodyData[i];
      const prev = i > 0 ? melodyData[i - 1] : null;
      const x = timeToX(p.time);
      const y = midiToY(p.midi);
      if (!prev || p.time - prev.time > 0.25) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    // 学生演唱轨迹（八度对齐 + 去毛刺 + 停顿 > 0.22s 主动断线）
    const colorByStatus = (st: string) => {
      if (st === 'hit') return '#30d158';
      if (st === 'high') return '#ff9f0a';
      if (st === 'low') return '#ff375f';
      return '#636366';
    };

    ctx.lineWidth = 2.2;
    for (let i = 0; i < analysis.points.length - 1; i++) {
      const p1 = analysis.points[i];
      const p2 = analysis.points[i + 1];
      if (p2.time - p1.time > 0.22) continue;
      ctx.strokeStyle = colorByStatus(p1.status);
      ctx.beginPath();
      ctx.moveTo(timeToX(p1.time), midiToY(p1.displayMidi));
      ctx.lineTo(timeToX(p2.time), midiToY(p2.displayMidi));
      ctx.stroke();
    }

    // 关键采样点（抽稀绘制避免 120Hz 下圆点挤成一团，偏离点稍突出）
    let lastDrawnX = -999;
    for (const pt of analysis.points) {
      const x = timeToX(pt.time);
      if (x - lastDrawnX < 5 && pt.status === 'hit') continue;
      lastDrawnX = x;
      const y = midiToY(pt.displayMidi);
      const r = pt.status === 'high' || pt.status === 'low' ? 3.2 : pt.status === 'hit' ? 2.4 : 1.8;
      ctx.fillStyle = colorByStatus(pt.status);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 悬停/点击诊断竖线
    if (hoverInfo) {
      const hx = timeToX(hoverInfo.time);
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, PADDING.top);
      ctx.lineTo(hx, height - PADDING.bottom);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    analysis,
    melodyData,
    tolerance,
    plotCanvasWidth,
    containerHeight,
    labelMode,
    timeRange,
    timeToX,
    selectedIssue,
    hoverInfo,
  ]);

  // 鼠标悬停 / 触屏点击诊断
  const inspectAtClientX = (clientX: number) => {
    const canvas = plotCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const pw = plotCanvasWidth - PADDING.left - PADDING.right;
    if (pw <= 0) return;

    const ratio = Math.max(0, Math.min(1, (localX - PADDING.left) / pw));
    const t = analysis.minTime + ratio * timeRange;

    // 寻找最近学生点
    let bestPt = null;
    let bestDist = 0.25;
    for (const pt of analysis.points) {
      const d = Math.abs(pt.time - t);
      if (d < bestDist) {
        bestDist = d;
        bestPt = pt;
      }
    }

    if (bestPt) {
      setHoverInfo({
        time: bestPt.time,
        xClient: clientX,
        refMidi: bestPt.refMidi,
        studentMidi: bestPt.displayMidi,
        signedDiff: bestPt.signedDiff,
        status: bestPt.status,
      });
      return;
    }

    // 检查是否落在漏唱区
    const missed = analysis.missedRegions.find((r) => t >= r.startTime && t <= r.endTime);
    if (missed) {
      setHoverInfo({
        time: t,
        xClient: clientX,
        refMidi: missed.avgMidi,
        status: 'missed',
      });
      return;
    }

    setHoverInfo(null);
  };

  if (!sampleData || sampleData.length === 0) {
    return null;
  }

  const evaluatedCount = analysis.hitCount + analysis.highCount + analysis.lowCount;
  const hitRate = evaluatedCount > 0 ? Math.round((analysis.hitCount / evaluatedCount) * 100) : 0;

  return (
    <div className="flex h-full w-full min-h-0 min-w-0 flex-col gap-1.5">
      {/* 顶部紧凑单行工具栏：图例 + 命中统计 + 标尺切换 + 视图切换 + 全屏 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2.5 text-[#b5b5bd]">
          <span className="flex items-center gap-1">
            <span className="inline-block h-0.5 w-3.5 rounded bg-[#0a84ff]" />
            标准旋律
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#30d158]" />
            唱准({hitRate}%)
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#ff9f0a]" />
            偏高↑
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#ff375f]" />
            偏低↓
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm border border-dashed border-[#aaa] bg-[#8e8e93]/30" />
            漏唱
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLabelMode((m) => (m === 'solfege' ? 'note' : 'solfege'))}
            className="rounded border border-[#3a3a3f] bg-[#252529] px-2 py-0.5 text-[11px] text-[#d4d4dc] hover:bg-[#323238] cursor-pointer"
            title="切换左侧纵轴显示唱名或国际音名"
          >
            {labelMode === 'solfege' ? '纵轴: 唱名(do re)' : '纵轴: 音名(C4 D4)'}
          </button>
          <button
            type="button"
            onClick={() => setFitMode((m) => (m === 'scroll' ? 'fit' : 'scroll'))}
            className="rounded border border-[#3a3a3f] bg-[#252529] px-2 py-0.5 text-[11px] text-[#d4d4dc] hover:bg-[#323238] cursor-pointer"
            title="切换横向舒展滚动或全曲一屏总览"
          >
            {fitMode === 'scroll' ? '视图: 舒展滚动' : '视图: 全曲总览'}
          </button>
          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="rounded border border-[#0a84ff]/50 bg-[#0a84ff]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#5ac8fa] hover:bg-[#0a84ff]/25 cursor-pointer"
            >
              {isFullscreen ? '✕ 退出全屏' : '🔍 放大讲评'}
            </button>
          )}
        </div>
      </div>

      {/* 重点错音定位胶囊条 + 局部片段回放对比 */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 text-[11px]">
        {analysis.issues.length > 0 ? (
          <>
            <span className="text-[#8e8e93] font-medium">重点纠错：</span>
            {analysis.issues.map((issue) => {
              const active = selectedIssueId === issue.id;
              const styleMap =
                issue.kind === 'high'
                  ? active
                    ? 'border-[#ff9f0a] bg-[#ff9f0a]/25 text-[#ffd180]'
                    : 'border-[#ff9f0a]/40 bg-[#ff9f0a]/10 text-[#ffb340] hover:bg-[#ff9f0a]/20'
                  : issue.kind === 'low'
                    ? active
                      ? 'border-[#ff375f] bg-[#ff375f]/25 text-[#ff8fa3]'
                      : 'border-[#ff375f]/40 bg-[#ff375f]/10 text-[#ff6482] hover:bg-[#ff375f]/20'
                    : active
                      ? 'border-[#aeaeb2] bg-[#8e8e93]/30 text-white'
                      : 'border-[#636366] bg-[#3a3a3c]/60 text-[#d1d1d6] hover:bg-[#48484a]';
              return (
                <button
                  key={issue.id}
                  type="button"
                  onClick={() => handleSelectIssue(issue)}
                  className={`rounded-full border px-2.5 py-0.5 transition-colors cursor-pointer ${styleMap}`}
                >
                  {issue.label}
                </button>
              );
            })}

            {selectedIssue && (refBuffer || studentAudioUrl) && (
              <div className="ml-auto flex items-center gap-1.5">
                {refBuffer && (
                  <button
                    type="button"
                    onClick={() =>
                      playingKind === 'ref'
                        ? stopSnippetPlayback()
                        : handlePlayRefSnippet(selectedIssue)
                    }
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                      playingKind === 'ref'
                        ? 'border-[#0a84ff] bg-[#0a84ff] text-white'
                        : 'border-[#0a84ff]/50 bg-[#0a84ff]/15 text-[#5ac8fa] hover:bg-[#0a84ff]/25'
                    }`}
                  >
                    {playingKind === 'ref' ? '⏹ 停止范唱' : '🎵 听范唱这句'}
                  </button>
                )}
                {studentAudioUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      playingKind === 'student'
                        ? stopSnippetPlayback()
                        : handlePlayStudentSnippet(selectedIssue)
                    }
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                      playingKind === 'student'
                        ? 'border-[#30d158] bg-[#30d158] text-black'
                        : 'border-[#30d158]/50 bg-[#30d158]/15 text-[#30d158] hover:bg-[#30d158]/25'
                    }`}
                  >
                    {playingKind === 'student' ? '⏹ 停止学生' : '▶ 听学生这句'}
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <span className="rounded-full border border-[#30d158]/35 bg-[#30d158]/10 px-2.5 py-0.5 text-[#30d158]">
            ✨ 本次演唱整体音准稳定，未检出明显连续跑调或漏唱段落
          </span>
        )}
      </div>

      {/* 固定左侧音高轴 + 右侧可滚动旋律区 + 悬停诊断浮层 */}
      <div className="relative flex min-h-[150px] min-w-0 flex-1 overflow-hidden rounded-lg border border-[#333] bg-[#161618]">
        {/* 左侧固定纵轴 */}
        <canvas
          ref={axisCanvasRef}
          style={{ width: `${AXIS_WIDTH}px`, height: '100%', display: 'block', flexShrink: 0 }}
        />

        {/* 右侧可横向滚动画布 */}
        <div
          ref={scrollWrapRef}
          className="min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
        >
          <canvas
            ref={plotCanvasRef}
            onMouseMove={(e) => inspectAtClientX(e.clientX)}
            onMouseLeave={() => setHoverInfo(null)}
            onClick={(e) => inspectAtClientX(e.clientX)}
            style={{
              width: `${plotCanvasWidth}px`,
              height: `${containerHeight}px`,
              display: 'block',
              cursor: 'crosshair',
            }}
          />
        </div>

        {/* 交互诊断提示气泡 */}
        {hoverInfo && (
          <div className="pointer-events-none absolute left-[72px] top-2 z-10 rounded-lg border border-white/15 bg-black/85 px-3 py-1.5 text-xs text-white shadow-lg backdrop-blur-sm">
            <span className="font-mono text-[#8e8e93] mr-2">{hoverInfo.time.toFixed(1)}s</span>
            {hoverInfo.status === 'hit' && (
              <span className="text-[#30d158] font-semibold">
                ✅ 唱准了！
                {typeof hoverInfo.refMidi === 'number' &&
                  `（${midiToNoteName(hoverInfo.refMidi)} / ${midiToSolfege(hoverInfo.refMidi)}）`}
              </span>
            )}
            {hoverInfo.status === 'high' && (
              <span className="text-[#ff9f0a] font-semibold">
                📈 偏高 {Math.abs(hoverInfo.signedDiff || 0).toFixed(1)} 半音
                {typeof hoverInfo.refMidi === 'number' && typeof hoverInfo.studentMidi === 'number' && (
                  <span className="text-[#ccc] font-normal">
                    {' '}
                    · 标准 {midiToNoteName(hoverInfo.refMidi)}({midiToSolfege(hoverInfo.refMidi)}) → 实唱{' '}
                    {midiToNoteName(hoverInfo.studentMidi)}（稍微往下压一点）
                  </span>
                )}
              </span>
            )}
            {hoverInfo.status === 'low' && (
              <span className="text-[#ff375f] font-semibold">
                📉 偏低 {Math.abs(hoverInfo.signedDiff || 0).toFixed(1)} 半音
                {typeof hoverInfo.refMidi === 'number' && typeof hoverInfo.studentMidi === 'number' && (
                  <span className="text-[#ccc] font-normal">
                    {' '}
                    · 标准 {midiToNoteName(hoverInfo.refMidi)}({midiToSolfege(hoverInfo.refMidi)}) → 实唱{' '}
                    {midiToNoteName(hoverInfo.studentMidi)}（气息托住，往上提一点）
                  </span>
                )}
              </span>
            )}
            {hoverInfo.status === 'missed' && (
              <span className="text-[#d1d1d6] font-semibold">
                🔇 漏唱/未发声 · 建议跟着范唱补上这句
              </span>
            )}
            {hoverInfo.status === 'free' && (
              <span className="text-[#999]">间奏或换气间隙（不计入音准扣分）</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import SingingPortrait from '@/components/SingingPortrait';
import StudentCard from '@/components/StudentCard';
import AuthModal from '@/components/AuthModal';
import LibraryDrawer from '@/components/LibraryDrawer';
import AudioMixerBar, { type MixerVolumes } from '@/components/AudioMixerBar';
import {
  CONFIG,
  audioBufferToWav,
  autoCorrelate,
  calculateBalancedScoreData,
  extractMelody,
  extractSongTitleFromFileName,
  freqToMidi,
  getMidiY,
  getRMS,
  getRankInfo,
  type MelodyPoint,
  type SampleData,
  type StudentScoreData,
} from '@/lib/audio-analysis';
import {
  MultiTrackPlayer,
  blobToAudioBuffer,
  mixAudioBuffersToWav,
  type MixerTrackSpec,
} from '@/lib/audio-mixer';
import {
  generateOfflineHtmlPackage,
  triggerHtmlDownload,
} from '@/lib/offline-html-exporter';
import {
  LESSON_TYPE_META,
  type TextbookSongDetail,
  type UserProfileSummary,
} from '@/lib/textbook-catalog';

interface LoadedPartData {
  id: string;
  label: string;
  voiceBuffer: AudioBuffer;
  voiceFile: Blob | null;
  demoBuffer?: AudioBuffer | null;
  melodyData: MelodyPoint[];
}

interface StudentPortraitContext {
  melodyData: MelodyPoint[];
  refBuffer: AudioBuffer | null;
  partLabel?: string;
}

interface AppData {
  ctx: AudioContext | null;
  analyser: AnalyserNode | null;
  refBuffer: AudioBuffer | null;
  refFile: Blob | null;
  accBuffer: AudioBuffer | null;
  accFile: Blob | null;
  demoBuffer: AudioBuffer | null;
  melodyData: MelodyPoint[];
  partsMap: Map<string, LoadedPartData>;
  mixer: MultiTrackPlayer;
  isPlaying: boolean;
  startTime: number;
  sampleData: SampleData[];
  micStream: MediaStream | null;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  rafId: number | null;
  studentAudioBlobs: Map<string, Blob>;
  studentLocalAudioUrls: Map<string, string>;
  studentPartContexts: Map<string, StudentPortraitContext>;
  overdubPart1Buffer: AudioBuffer | null;
  overdubPart1Name: string;
}

type OverdubStage = 'off' | 'ready_part1' | 'ready_part2' | 'done';

export default function Home() {
  const desktopCanvasRef = useRef<HTMLCanvasElement>(null);
  const mobileCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileRefRef = useRef<HTMLInputElement>(null);
  const filePart2Ref = useRef<HTMLInputElement>(null);
  const fileAccRef = useRef<HTMLInputElement>(null);
  const fileScoreRef = useRef<HTMLInputElement>(null);
  const auditionTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const appDataRef = useRef<AppData>({
    ctx: null,
    analyser: null,
    refBuffer: null,
    refFile: null,
    accBuffer: null,
    accFile: null,
    demoBuffer: null,
    melodyData: [],
    partsMap: new Map(),
    mixer: new MultiTrackPlayer(),
    isPlaying: false,
    startTime: 0,
    sampleData: [],
    micStream: null,
    recorder: null,
    chunks: [],
    rafId: null,
    studentAudioBlobs: new Map(),
    studentLocalAudioUrls: new Map(),
    studentPartContexts: new Map(),
    overdubPart1Buffer: null,
    overdubPart1Name: '',
  });

  // 核心评测状态
  const [realtimeScore, setRealtimeScore] = useState('--');
  const [realtimeStatus, setRealtimeStatus] = useState('Ready');
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('Processing...');
  const [studentScoreData, setStudentScoreData] = useState<StudentScoreData[]>([]);
  const [refLoaded, setRefLoaded] = useState(false);
  const [accLoaded, setAccLoaded] = useState(false);
  const [demoLoaded, setDemoLoaded] = useState(false);
  const [part2Loaded, setPart2Loaded] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [scoreImages, setScoreImages] = useState<string[]>([]);
  const [songTitle, setSongTitle] = useState('课堂曲目');
  const [shareLoading, setShareLoading] = useState(false);
  const [offlineExporting, setOfflineExporting] = useState(false);
  const [portraitStudentIndex, setPortraitStudentIndex] = useState(0);
  const [mobileTab, setMobileTab] = useState<'main' | 'records' | 'score'>('main');
  const [portraitExpanded, setPortraitExpanded] = useState(false);
  const [portraitFullscreen, setPortraitFullscreen] = useState(false);

  // 教材库 & 账号 & 二声部 & 混音试听状态
  const [activeSong, setActiveSong] = useState<TextbookSongDetail | null>(null);
  const [activePartId, setActivePartId] = useState<string>('main');
  const [isTwoPart, setIsTwoPart] = useState(false);
  const [overdubStage, setOverdubStage] = useState<OverdubStage>('off');
  const [duetAudioUrl, setDuetAudioUrl] = useState<string | null>(null);
  const [mixerVolumes, setMixerVolumes] = useState<MixerVolumes>({
    acc: 0.85,
    guide: 0.8,
    part1: 0.8,
    part2: 0.8,
  });
  const [isAuditioning, setIsAuditioning] = useState(false);
  const [auditionTime, setAuditionTime] = useState(0);
  const [trackDuration, setTrackDuration] = useState(0);

  const [user, setUser] = useState<UserProfileSummary | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [libraryDrawerOpen, setLibraryDrawerOpen] = useState(false);

  const activePartIdRef = useRef(activePartId);
  activePartIdRef.current = activePartId;
  const isTwoPartRef = useRef(isTwoPart);
  isTwoPartRef.current = isTwoPart;
  const overdubStageRef = useRef(overdubStage);
  overdubStageRef.current = overdubStage;
  const mixerVolumesRef = useRef(mixerVolumes);
  mixerVolumesRef.current = mixerVolumes;

  const activeTolerance = activeSong?.tolerance || CONFIG.tolerance;

  // ================= 1. 工具函数 =================
  const safeParseJSON = async (
    response: Response
  ): Promise<{ success: boolean; data?: Record<string, unknown>; error?: string }> => {
    try {
      const text = await response.text();
      if (!text) return { success: false, error: '服务器返回空响应' };
      try {
        return { success: true, data: JSON.parse(text) };
      } catch {
        console.error('JSON parse error, response text:', text.substring(0, 200));
        return { success: false, error: `服务器返回非JSON响应: ${text.substring(0, 100)}` };
      }
    } catch {
      return { success: false, error: '读取响应失败' };
    }
  };

  const showLoading = (show: boolean, text = 'Processing...') => {
    setLoading(show);
    setLoadingText(text);
  };

  const ensureAudioContext = (): AudioContext => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!appDataRef.current.ctx) {
      appDataRef.current.ctx = new AudioCtx();
    }
    return appDataRef.current.ctx;
  };

  const stopMicTracks = () => {
    const data = appDataRef.current;
    if (data.micStream) {
      data.micStream.getTracks().forEach((track) => track.stop());
      data.micStream = null;
    }
  };

  const cancelDrawLoop = () => {
    const data = appDataRef.current;
    if (data.rafId !== null) {
      cancelAnimationFrame(data.rafId);
      data.rafId = null;
    }
  };

  const refreshTrackDuration = () => {
    const data = appDataRef.current;
    let maxDur = 0;
    if (data.refBuffer) maxDur = Math.max(maxDur, data.refBuffer.duration);
    if (data.accBuffer) maxDur = Math.max(maxDur, data.accBuffer.duration);
    if (data.demoBuffer) maxDur = Math.max(maxDur, data.demoBuffer.duration);
    data.partsMap.forEach((p) => {
      if (p.voiceBuffer) maxDur = Math.max(maxDur, p.voiceBuffer.duration);
      if (p.demoBuffer) maxDur = Math.max(maxDur, p.demoBuffer.duration);
    });
    setTrackDuration(maxDur);
  };

  const stopAudition = useCallback(() => {
    if (auditionTimerRef.current) {
      clearInterval(auditionTimerRef.current);
      auditionTimerRef.current = null;
    }
    if (!appDataRef.current.isPlaying) {
      appDataRef.current.mixer.stop();
    }
    setIsAuditioning(false);
  }, []);

  // ================= 2. 实时绘制 =================
  const drawLoop = (preview = false) => {
    const data = appDataRef.current;
    if (!preview && !data.isPlaying) return;

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const canvas = isMobile ? mobileCanvasRef.current : desktopCanvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const now = !preview && data.ctx ? data.ctx.currentTime - data.startTime : 0;

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    // 实时音频波形
    if (!preview && data.analyser) {
      const wave = new Uint8Array(data.analyser.frequencyBinCount);
      data.analyser.getByteTimeDomainData(wave);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(10, 132, 255, 0.3)';
      ctx.beginPath();
      const slice = w / wave.length;
      let x = 0;
      for (let i = 0; i < wave.length; i += 4) {
        const v = wave[i] / 128.0;
        const y = v * h * 0.8;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += slice * 4;
      }
      ctx.stroke();
    }

    // 绘制参考旋律线（二声部模式下同时用淡紫色参考线叠加另一声部，帮助学生建立和声听觉）
    const centerX = w / 3;
    if (isTwoPartRef.current) {
      const otherPartId = activePartIdRef.current === 'part1' ? 'part2' : 'part1';
      const otherPart = data.partsMap.get(otherPartId);
      if (otherPart?.melodyData?.length) {
        ctx.fillStyle = 'rgba(191, 90, 242, 0.16)';
        for (let i = 0; i < otherPart.melodyData.length; i++) {
          const p = otherPart.melodyData[i];
          const x = centerX + (p.time - now) * CONFIG.scrollSpeed;
          if (x > -10 && x < w) {
            const y = getMidiY(p.midi, h);
            ctx.fillRect(x, y - 2, 4, 4);
          }
        }
      }
    }

    ctx.fillStyle =
      isTwoPartRef.current && activePartIdRef.current === 'part2'
        ? 'rgba(216, 150, 255, 0.5)'
        : 'rgba(255, 255, 255, 0.36)';
    let currentNote: MelodyPoint | undefined;

    const melodyData = data.melodyData;
    for (let i = 0; i < melodyData.length; i++) {
      const p = melodyData[i];
      const x = centerX + (p.time - now) * CONFIG.scrollSpeed;
      if (x > -10 && x < w) {
        const y = getMidiY(p.midi, h);
        ctx.fillRect(x, y - 3, 4, 6);
        if (Math.abs(x - centerX) < 5) currentNote = p;
      }
    }

    // 实时音高分析（仅非预览模式）
    if (!preview && data.analyser && data.ctx) {
      const buffer = new Float32Array(2048);
      data.analyser.getFloatTimeDomainData(buffer);
      const rms = getRMS(buffer);
      const freq = autoCorrelate(buffer, data.ctx.sampleRate);

      if (rms > CONFIG.voiceVolThreshold && freq && freq > 60) {
        const userMidi = freqToMidi(freq);
        let displayMidi = userMidi;
        let isHit = false;
        let pitchDiff = 0;

        if (currentNote) {
          const diff = currentNote.midi - userMidi;
          const octOffset = 12 * Math.round(diff / 12);
          const normDiff = Math.abs(currentNote.midi - (userMidi + octOffset));
          pitchDiff = normDiff;
          displayMidi = userMidi + octOffset;

          if (normDiff < activeTolerance) {
            isHit = true;
            setRealtimeScore('✨');
            if (normDiff < 1.0) displayMidi = currentNote.midi;
          } else {
            setRealtimeScore(diff > 0 ? '📉' : '📈');
          }
        }

        const y = getMidiY(displayMidi, h);
        ctx.beginPath();
        ctx.arc(centerX, y, 8, 0, Math.PI * 2);
        ctx.fillStyle = isHit ? '#30d158' : '#ff453a';
        ctx.fill();

        data.sampleData.push({
          time: now,
          volume: rms,
          hasPitch: true,
          isHit,
          pitchDiff,
          midi: userMidi,
        });
      } else {
        if (rms > CONFIG.voiceVolThreshold) {
          setRealtimeScore('...');
        }
        data.sampleData.push({
          time: now,
          volume: rms,
          hasPitch: false,
          isHit: false,
        });
      }
    }

    // 绘制中心基准线
    ctx.beginPath();
    ctx.moveTo(centerX, 0);
    ctx.lineTo(centerX, h);
    ctx.strokeStyle = '#fff';
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (!preview && data.isPlaying) {
      data.rafId = requestAnimationFrame(() => drawLoop(false));
    }
  };

  // ================= 3. 多轨混音试听控制 =================
  const buildAuditionTracks = (): MixerTrackSpec[] => {
    const data = appDataRef.current;
    const vols = mixerVolumesRef.current;
    const tracks: MixerTrackSpec[] = [];

    if (data.accBuffer) {
      tracks.push({ id: 'acc', buffer: data.accBuffer, gain: vols.acc });
    }

    if (isTwoPartRef.current) {
      const p1 = data.partsMap.get('part1');
      const p2 = data.partsMap.get('part2');
      const p1Buf = p1?.demoBuffer || p1?.voiceBuffer;
      const p2Buf = p2?.demoBuffer || p2?.voiceBuffer;
      if (p1Buf) tracks.push({ id: 'part1', buffer: p1Buf, gain: vols.part1 });
      if (p2Buf) tracks.push({ id: 'part2', buffer: p2Buf, gain: vols.part2 });
      if (!p1Buf && !p2Buf && data.demoBuffer) {
        tracks.push({ id: 'guide', buffer: data.demoBuffer, gain: vols.guide });
      }
    } else {
      const guideBuf = data.demoBuffer || data.refBuffer;
      if (guideBuf) {
        tracks.push({ id: 'guide', buffer: guideBuf, gain: vols.guide });
      }
    }
    return tracks;
  };

  const startAuditionAt = async (offsetSec: number) => {
    const data = appDataRef.current;
    if (data.isPlaying) return;
    const ctx = ensureAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const tracks = buildAuditionTracks();
    if (tracks.length === 0) return;

    stopAudition();
    const { duration } = data.mixer.start(ctx, tracks, offsetSec, () => {
      stopAudition();
      setAuditionTime(0);
    });
    setTrackDuration(duration);
    setIsAuditioning(true);
    setAuditionTime(offsetSec);

    auditionTimerRef.current = setInterval(() => {
      if (data.mixer.isRunning()) {
        setAuditionTime(data.mixer.getCurrentTime());
      }
    }, 120);
  };

  const handleToggleAudition = () => {
    if (isAuditioning) {
      const cur = appDataRef.current.mixer.getCurrentTime();
      stopAudition();
      setAuditionTime(cur);
    } else {
      const startFrom = auditionTime >= trackDuration - 0.3 ? 0 : auditionTime;
      startAuditionAt(startFrom);
    }
  };

  const handleSeekAudition = (timeSec: number) => {
    setAuditionTime(timeSec);
    if (isAuditioning) {
      startAuditionAt(timeSec);
    }
  };

  const handleChangeVolume = (key: keyof MixerVolumes, val: number) => {
    setMixerVolumes((prev) => {
      const next = { ...prev, [key]: val };
      mixerVolumesRef.current = next;
      return next;
    });
    appDataRef.current.mixer.setTrackGain(key, val);
  };

  const handleApplyTwoPartPreset = (preset: 'full' | 'part1' | 'part2' | 'acc') => {
    const next: MixerVolumes =
      preset === 'full'
        ? { acc: 0.75, guide: 0.8, part1: 0.85, part2: 0.85 }
        : preset === 'part1'
          ? { acc: 0.65, guide: 0.8, part1: 0.95, part2: 0 }
          : preset === 'part2'
            ? { acc: 0.65, guide: 0.8, part1: 0, part2: 0.95 }
            : { acc: 0.9, guide: 0, part1: 0, part2: 0 };

    setMixerVolumes(next);
    mixerVolumesRef.current = next;
    appDataRef.current.mixer.setTrackGain('acc', next.acc);
    appDataRef.current.mixer.setTrackGain('part1', next.part1);
    appDataRef.current.mixer.setTrackGain('part2', next.part2);
  };

  // 切换二声部当前评测声部
  const switchActivePart = (partId: string) => {
    if (isPlaying) return;
    const part = appDataRef.current.partsMap.get(partId);
    if (!part) return;
    stopAudition();
    appDataRef.current.refBuffer = part.voiceBuffer;
    appDataRef.current.refFile = part.voiceFile;
    appDataRef.current.melodyData = part.melodyData;
    setActivePartId(partId);
    setRefLoaded(true);
    setTimeout(() => drawLoop(true), 60);
  };

  // ================= 4. 文件上传与教材曲目加载 =================
  const loadFile = async (
    file: File | null,
    type: 'ref' | 'acc' | 'part2',
    updateTitle = true
  ) => {
    if (!file) return;

    stopAudition();
    showLoading(true, '正在分析音频...');
    const ctx = ensureAudioContext();

    try {
      const ab = await file.arrayBuffer();
      const buffer = await ctx.decodeAudioData(ab.slice(0));

      if (type === 'ref') {
        const melodyData = extractMelody(buffer);
        appDataRef.current.refBuffer = buffer;
        appDataRef.current.refFile = file;
        appDataRef.current.melodyData = melodyData;
        const partId = isTwoPartRef.current ? 'part1' : 'main';
        appDataRef.current.partsMap.set(partId, {
          id: partId,
          label: isTwoPartRef.current ? '一声部' : '主旋律',
          voiceBuffer: buffer,
          voiceFile: file,
          melodyData,
        });
        setActivePartId(partId);
        if (updateTitle && file.name) {
          setActiveSong(null);
          setSongTitle(extractSongTitleFromFileName(file.name));
        }
        setRefLoaded(true);
        refreshTrackDuration();
        setTimeout(() => drawLoop(true), 80);
      } else if (type === 'part2') {
        const melodyData = extractMelody(buffer);
        // 若此前只有 main 轨，平滑升级为 part1 + part2 二声部模式
        const mainPart = appDataRef.current.partsMap.get('main');
        if (mainPart && !appDataRef.current.partsMap.has('part1')) {
          appDataRef.current.partsMap.set('part1', {
            ...mainPart,
            id: 'part1',
            label: '一声部',
          });
          appDataRef.current.partsMap.delete('main');
        }
        appDataRef.current.partsMap.set('part2', {
          id: 'part2',
          label: '二声部',
          voiceBuffer: buffer,
          voiceFile: file,
          melodyData,
        });
        setIsTwoPart(true);
        setPart2Loaded(true);
        if (!appDataRef.current.refBuffer) {
          appDataRef.current.refBuffer = buffer;
          appDataRef.current.refFile = file;
          appDataRef.current.melodyData = melodyData;
          setActivePartId('part2');
          setRefLoaded(true);
        } else {
          setActivePartId('part1');
        }
        refreshTrackDuration();
        setTimeout(() => drawLoop(true), 80);
      } else {
        appDataRef.current.accBuffer = buffer;
        appDataRef.current.accFile = file;
        setAccLoaded(true);
        refreshTrackDuration();
      }
    } catch (e) {
      console.error('文件加载失败:', e);
      alert('文件加载失败，请确认音频格式正确（支持 MP3 / WAV / OGG / M4A）');
    } finally {
      showLoading(false);
    }
  };

  const handleRefUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    loadFile(file, 'ref', true);
    e.target.value = '';
  };

  const handlePart2Upload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    loadFile(file, 'part2', false);
    e.target.value = '';
  };

  const handleAccUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    loadFile(file, 'acc', false);
    e.target.value = '';
  };

  const handleScoreUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    Promise.all(
      Array.from(files).map(
        (file) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (evt) => resolve(String(evt.target?.result || ''));
            reader.onerror = () => reject(new Error('读取图片失败'));
            reader.readAsDataURL(file);
          })
      )
    )
      .then((urls) => setScoreImages(urls.filter(Boolean)))
      .catch(() => alert('读取乐谱图片失败'));
    e.target.value = '';
  };

  // 从教材曲库一键载入整首歌唱课（支持预提取旋律、多声部、多页乐谱、原唱范听）
  const loadFromTextbookSong = async (songId: string) => {
    if (appDataRef.current.isPlaying) {
      alert('请先结束当前录制评测后再切换教材曲目');
      return;
    }
    stopAudition();
    showLoading(true, '正在载入教材歌唱课...');

    try {
      const res = await fetch(`/api/songs/${encodeURIComponent(songId)}`);
      const parseRes = await safeParseJSON(res);
      const detail = parseRes.data?.data as TextbookSongDetail | undefined;

      if (!parseRes.success || !parseRes.data?.success || !detail) {
        alert((parseRes.data?.error as string) || '加载教材曲目失败');
        return;
      }

      const data = appDataRef.current;
      // 清理旧课堂状态
      data.studentLocalAudioUrls.forEach((url) => URL.revokeObjectURL(url));
      data.studentLocalAudioUrls.clear();
      data.studentAudioBlobs.clear();
      data.studentPartContexts.clear();
      data.partsMap.clear();
      data.accBuffer = null;
      data.accFile = null;
      data.demoBuffer = null;
      data.overdubPart1Buffer = null;
      data.overdubPart1Name = '';
      if (duetAudioUrl) {
        URL.revokeObjectURL(duetAudioUrl);
        setDuetAudioUrl(null);
      }

      setStudentScoreData([]);
      setPortraitStudentIndex(0);
      setPortraitExpanded(false);
      setOverdubStage('off');
      setActiveSong(detail);
      setSongTitle(detail.title);
      setScoreImages(detail.scoreImageUrls || []);
      setAuditionTime(0);

      // 优先渲染预提取标准旋律，做到 0.2s 视觉就位
      const firstPart = detail.parts[0];
      if (firstPart?.melodyData?.length) {
        data.melodyData = firstPart.melodyData;
        setTimeout(() => drawLoop(true), 40);
      }

      const ctx = ensureAudioContext();
      const decodeUrl = async (url?: string | null): Promise<{ buffer: AudioBuffer; blob: Blob } | null> => {
        if (!url) return null;
        const r = await fetch(url);
        const blob = await r.blob();
        const ab = await blob.arrayBuffer();
        const buffer = await ctx.decodeAudioData(ab.slice(0));
        return { buffer, blob };
      };

      setLoadingText(`正在并行解码《${detail.title}》音轨...`);

      const [accRes, demoRes, partResults] = await Promise.all([
        decodeUrl(detail.accompanimentUrl),
        decodeUrl(detail.demoUrl),
        Promise.all(
          detail.parts.map(async (p) => {
            const [voiceRes, partDemoRes] = await Promise.all([
              decodeUrl(p.voiceUrl),
              decodeUrl(p.demoUrl),
            ]);
            return { part: p, voiceRes, partDemoRes };
          })
        ),
      ]);

      if (accRes) {
        data.accBuffer = accRes.buffer;
        data.accFile = accRes.blob;
        setAccLoaded(true);
      } else {
        setAccLoaded(false);
      }

      if (demoRes) {
        data.demoBuffer = demoRes.buffer;
        setDemoLoaded(true);
      } else {
        setDemoLoaded(false);
      }

      for (const item of partResults) {
        if (!item.voiceRes) continue;
        const melody =
          item.part.melodyData && item.part.melodyData.length > 0
            ? item.part.melodyData
            : extractMelody(item.voiceRes.buffer);
        data.partsMap.set(item.part.id, {
          id: item.part.id,
          label: item.part.label,
          voiceBuffer: item.voiceRes.buffer,
          voiceFile: item.voiceRes.blob,
          demoBuffer: item.partDemoRes?.buffer || null,
          melodyData: melody,
        });
      }

      const twoPart = detail.voiceMode === 'two_part' && data.partsMap.size >= 2;
      setIsTwoPart(twoPart);
      setPart2Loaded(twoPart);

      const initialPartId = twoPart
        ? data.partsMap.has('part1')
          ? 'part1'
          : Array.from(data.partsMap.keys())[0]
        : Array.from(data.partsMap.keys())[0] || 'main';
      const initialPart = data.partsMap.get(initialPartId);

      if (initialPart) {
        data.refBuffer = initialPart.voiceBuffer;
        data.refFile = initialPart.voiceFile;
        data.melodyData = initialPart.melodyData;
        setActivePartId(initialPart.id);
        setRefLoaded(true);
      } else {
        setRefLoaded(false);
      }

      // 默认混音音量：方便老师先试听原唱/合唱，评测时自动防串音静音被测声部
      setMixerVolumes({ acc: 0.85, guide: 0.8, part1: 0.85, part2: 0.85 });
      refreshTrackDuration();
      setTimeout(() => drawLoop(true), 80);

      // 同步更新地址栏 ?song=（不刷新页面）
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('song', detail.id);
        url.searchParams.delete('share');
        window.history.replaceState({}, '', url.toString());
      }
    } catch (err) {
      console.error('loadFromTextbookSong error:', err);
      alert('载入教材曲目时音频解码失败，请检查网络连接后重试');
    } finally {
      showLoading(false);
    }
  };

  // ================= 5. 开始 / 结束评测（含二声部防串音 & 叠录合唱） =================
  const startSession = async () => {
    const data = appDataRef.current;
    if (data.isPlaying || studentScoreData.length >= 4) return;
    if (!data.refBuffer) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      alert('当前浏览器环境不支持调用麦克风，请使用 HTTPS 站点或 Chrome / Edge 浏览器。');
      return;
    }

    stopAudition();
    const ctx = ensureAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    // 先申请麦克风权限，避免弹窗等待期间伴奏已经开始播放
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      console.error('麦克风启动失败:', err);
      alert('麦克风启动失败，请允许浏览器访问麦克风后重试');
      return;
    }

    try {
      const micSource = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      micSource.connect(analyser);

      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.start();

      // 构建评测时的同步多轨伴奏（防串音策略：有伴奏时默认将被测声部导唱静音）
      const vols = mixerVolumesRef.current;
      const tracks: MixerTrackSpec[] = [];
      const nextRecVols = { ...vols };

      if (data.accBuffer) {
        tracks.push({ id: 'acc', buffer: data.accBuffer, gain: vols.acc });
      }

      if (isTwoPartRef.current) {
        const curPart = activePartIdRef.current;
        const p1 = data.partsMap.get('part1');
        const p2 = data.partsMap.get('part2');
        const p1Buf = p1?.demoBuffer || p1?.voiceBuffer;
        const p2Buf = p2?.demoBuffer || p2?.voiceBuffer;

        if (overdubStageRef.current === 'ready_part2' && data.overdubPart1Buffer) {
          // 声部叠录合唱第 2 步：同步回放刚录制的一声部学生真实录音！
          tracks.push({
            id: 'overdubPart1',
            buffer: data.overdubPart1Buffer,
            gain: 0.9,
          });
          nextRecVols.part1 = 0;
          nextRecVols.part2 = 0;
        } else {
          // 常规二声部评测：自动静音被评测声部（防音箱串音），允许保留另一声部陪唱抗干扰
          if (curPart === 'part1') {
            nextRecVols.part1 = data.accBuffer ? 0 : Math.max(vols.part1, 0.7);
          } else {
            nextRecVols.part2 = data.accBuffer ? 0 : Math.max(vols.part2, 0.7);
          }
          if (p1Buf) tracks.push({ id: 'part1', buffer: p1Buf, gain: nextRecVols.part1 });
          if (p2Buf) tracks.push({ id: 'part2', buffer: p2Buf, gain: nextRecVols.part2 });
        }
      } else {
        const guideBuf = data.demoBuffer || data.refBuffer;
        nextRecVols.guide = data.accBuffer ? 0 : Math.max(vols.guide, 0.75);
        if (guideBuf) {
          tracks.push({ id: 'guide', buffer: guideBuf, gain: nextRecVols.guide });
        }
      }

      setMixerVolumes(nextRecVols);
      mixerVolumesRef.current = nextRecVols;

      const { startTime } = data.mixer.start(ctx, tracks, 0, () => {
        stopSession();
      });

      data.micStream = stream;
      data.analyser = analyser;
      data.recorder = recorder;
      data.chunks = chunks;
      data.startTime = startTime;
      data.isPlaying = true;
      data.sampleData = [];

      setIsPlaying(true);
      setRealtimeStatus(
        overdubStageRef.current === 'ready_part2'
          ? '叠录二声部合唱中...'
          : isTwoPartRef.current
            ? `评测${activePartIdRef.current === 'part2' ? '二声部' : '一声部'}...`
            : 'Recording...'
      );
      setRealtimeScore('--');

      drawLoop(false);
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      console.error('评测启动失败:', err);
      alert('评测启动失败，请刷新页面后重试');
    }
  };

  const stopSession = () => {
    const data = appDataRef.current;
    if (!data.isPlaying) return;

    data.isPlaying = false;
    setIsPlaying(false);
    cancelDrawLoop();
    data.mixer.stop();

    const capturedSamples = [...data.sampleData];
    const recorder = data.recorder;

    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = () => {
        stopMicTracks();
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(data.chunks, { type: mimeType });
        finalizeEvaluation(capturedSamples, blob);
        setRealtimeStatus('Finished');
        drawLoop(true);
      };
      recorder.stop();
    } else {
      stopMicTracks();
      setRealtimeStatus('Finished');
      drawLoop(true);
    }
  };

  const finalizeEvaluation = async (capturedSamples: SampleData[], blob: Blob) => {
    const data = appDataRef.current;
    const currentMelody = [...data.melodyData];
    const currentRefBuffer = data.refBuffer;
    const result = calculateBalancedScoreData(capturedSamples, currentMelody);
    if (!result) {
      alert('未检测到有效演唱声音，请检查麦克风输入后重试。');
      return;
    }

    const curPart = data.partsMap.get(activePartIdRef.current);
    const partSuffix = isTwoPartRef.current && curPart ? ` · ${curPart.label}` : '';
    const nextIndex = studentScoreData.length;
    const id = `stu_${Date.now()}_${nextIndex}`;
    const name = `同学 ${String.fromCharCode(65 + nextIndex)}${partSuffix}`;
    const rankInfo = getRankInfo(result.total);

    data.studentAudioBlobs.set(id, blob);
    const localUrl = URL.createObjectURL(blob);
    data.studentLocalAudioUrls.set(id, localUrl);
    data.studentPartContexts.set(id, {
      melodyData: currentMelody,
      refBuffer: currentRefBuffer,
      partLabel: curPart?.label,
    });

    const newScore: StudentScoreData = {
      id,
      name,
      total: result.total,
      pitch: result.pitch,
      rhythm: result.rhythm,
      emotion: result.emotion,
      rank: `Lv.${rankInfo.lv}`,
      rankColor: rankInfo.color,
      rankTitle: rankInfo.title,
      comments: result.comments,
      phraseScores: result.phraseScores,
      sampleData: result.alignedSampleData,
      timeOffset: result.timeOffset,
    };

    setStudentScoreData((prev) => [newScore, ...prev]);
    setPortraitStudentIndex(0);
    setPortraitExpanded(true);

    // 声部叠录合唱状态流转
    if (isTwoPartRef.current && overdubStageRef.current === 'ready_part1') {
      try {
        const ctx = ensureAudioContext();
        const p1AudioBuf = await blobToAudioBuffer(ctx, blob);
        data.overdubPart1Buffer = p1AudioBuf;
        data.overdubPart1Name = name;
        setOverdubStage('ready_part2');
        switchActivePart('part2');
      } catch (err) {
        console.warn('解码一声部叠录音频失败:', err);
      }
    } else if (
      isTwoPartRef.current &&
      overdubStageRef.current === 'ready_part2' &&
      data.overdubPart1Buffer
    ) {
      try {
        const ctx = ensureAudioContext();
        const p2AudioBuf = await blobToAudioBuffer(ctx, blob);
        const mixTracks: { buffer: AudioBuffer; gain: number }[] = [
          { buffer: data.overdubPart1Buffer, gain: 0.9 },
          { buffer: p2AudioBuf, gain: 0.9 },
        ];
        if (data.accBuffer) {
          mixTracks.push({ buffer: data.accBuffer, gain: 0.42 });
        }
        const duetBlob = mixAudioBuffersToWav(mixTracks);
        if (duetAudioUrl) URL.revokeObjectURL(duetAudioUrl);
        const duetUrl = URL.createObjectURL(duetBlob);
        setDuetAudioUrl(duetUrl);
        setOverdubStage('done');
      } catch (err) {
        console.warn('合成双声部合唱音频失败:', err);
        setOverdubStage('done');
      }
    }
  };

  const toggleOverdubChoirMode = () => {
    if (!isTwoPart || isPlaying) return;
    if (overdubStage === 'off' || overdubStage === 'done') {
      appDataRef.current.overdubPart1Buffer = null;
      if (duetAudioUrl) {
        URL.revokeObjectURL(duetAudioUrl);
        setDuetAudioUrl(null);
      }
      switchActivePart('part1');
      setOverdubStage('ready_part1');
    } else {
      appDataRef.current.overdubPart1Buffer = null;
      setOverdubStage('off');
    }
  };

  const resetClassroom = () => {
    if (appDataRef.current.isPlaying) {
      stopSession();
    }
    stopAudition();
    if (!confirm('确定要清空本轮课堂评分记录吗？')) return;
    const data = appDataRef.current;
    data.studentLocalAudioUrls.forEach((url) => URL.revokeObjectURL(url));
    data.studentLocalAudioUrls.clear();
    data.studentAudioBlobs.clear();
    data.studentPartContexts.clear();
    data.overdubPart1Buffer = null;
    data.sampleData = [];
    if (duetAudioUrl) {
      URL.revokeObjectURL(duetAudioUrl);
      setDuetAudioUrl(null);
    }

    setStudentScoreData([]);
    setPortraitStudentIndex(0);
    setPortraitExpanded(false);
    setPortraitFullscreen(false);
    setOverdubStage('off');
    setRealtimeScore('--');
    setRealtimeStatus('Ready');
  };

  // ================= 6. 导出离线课堂 HTML =================
  const handleExportOfflineHtml = async () => {
    const data = appDataRef.current;
    if (!data.refBuffer) {
      alert('请先选择教材曲目或上传「1. 干声(必选)」后再导出离线课堂包。');
      return;
    }

    const defaultTitle =
      isTwoPart && activePartId
        ? `${songTitle}-${activePartId === 'part2' ? '二声部' : '一声部'}`
        : songTitle;

    const inputTitle = window.prompt(
      '请输入离线课堂包的曲目名称（将作为离线 HTML 的标题和文件名）：',
      defaultTitle
    );
    if (inputTitle === null) return;
    const finalTitle = inputTitle.trim() || defaultTitle || '课堂曲目';

    setOfflineExporting(true);
    showLoading(true, '正在准备离线课堂 HTML...');

    try {
      const pkg = await generateOfflineHtmlPackage({
        songTitle: finalTitle,
        refBuffer: data.refBuffer,
        refFile: data.refFile,
        accBuffer: data.accBuffer,
        accFile: data.accFile,
        scoreImage: scoreImages[0] || null,
        melodyData: data.melodyData,
        onProgress: (text) => setLoadingText(text),
      });

      triggerHtmlDownload(pkg.html, pkg.fileName);
      const sizeMB = (pkg.sizeBytes / (1024 * 1024)).toFixed(2);
      alert(
        `离线课堂包已导出！\n\n` +
          `文件名：${pkg.fileName}\n` +
          `文件大小：${sizeMB} MB\n\n` +
          `课室使用说明：\n` +
          `1. 将该 HTML 文件拷入教室电脑 / 希沃一体机（无需联网）\n` +
          `2. 用 Chrome 或 Edge 浏览器双击打开，点击「开始评测」即可直接上课。`
      );
    } catch (error) {
      console.error('Export offline HTML error:', error);
      alert('导出离线 HTML 失败，请重试。');
    } finally {
      setOfflineExporting(false);
      showLoading(false);
    }
  };

  // ================= 7. 云端分享与恢复 =================
  const loadFromShare = async (shareId: string) => {
    showLoading(true, '正在加载分享数据...');
    try {
      const response = await fetch(`/api/share/${shareId}`);
      const parseRes = await safeParseJSON(response);
      const result = parseRes.data as
        | {
            success?: boolean;
            data?: {
              voiceUrl?: string;
              accompanimentUrl?: string;
              scoreImageUrl?: string;
              scores?: StudentScoreData[];
              songId?: string | null;
              songTitle?: string | null;
            };
          }
        | undefined;

      if (parseRes.success && result?.success && result.data) {
        const { voiceUrl, accompanimentUrl, scoreImageUrl, scores, songId, songTitle: sharedTitle } =
          result.data;

        if (songId) {
          await loadFromTextbookSong(songId);
        } else {
          if (sharedTitle) setSongTitle(sharedTitle);
          if (voiceUrl && !voiceUrl.startsWith('song:')) {
            setLoadingText('正在加载干声...');
            const audioResponse = await fetch(voiceUrl);
            const audioBlob = await audioResponse.blob();
            const audioFile = new File([audioBlob], 'ref_audio.wav', {
              type: audioBlob.type || 'audio/wav',
            });
            await loadFile(audioFile, 'ref', false);
          }

          if (accompanimentUrl) {
            setLoadingText('正在加载伴奏...');
            const audioResponse = await fetch(accompanimentUrl);
            const audioBlob = await audioResponse.blob();
            const audioFile = new File([audioBlob], 'acc_audio.wav', {
              type: audioBlob.type || 'audio/wav',
            });
            await loadFile(audioFile, 'acc', false);
          }

          if (scoreImageUrl) {
            setScoreImages([scoreImageUrl]);
          }
        }

        if (scores && scores.length > 0) {
          setLoadingText('正在恢复评分记录...');
          setStudentScoreData(scores);
          setPortraitStudentIndex(0);
        }
      } else {
        alert('分享数据不存在或已过期');
      }
    } catch (error) {
      console.error('Load share data error:', error);
      alert('加载分享数据失败');
    } finally {
      showLoading(false);
    }
  };

  const uploadBlobToServer = async (
    blob: Blob,
    fileName: string,
    type: string
  ): Promise<string | null> => {
    const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' });
    const formData = new FormData();
    formData.append('file', file);
    formData.append('type', type);

    const response = await fetch('/api/upload', {
      method: 'POST',
      body: formData,
    });
    const parseResult = await safeParseJSON(response);
    if (parseResult.success && parseResult.data?.success && typeof parseResult.data.url === 'string') {
      return parseResult.data.url;
    }
    console.error(`Upload ${type} failed:`, parseResult.error || parseResult.data?.error);
    return null;
  };

  const handleShare = async () => {
    const data = appDataRef.current;
    const hasVoice = data.refBuffer !== null;
    const hasStudents = studentScoreData.length > 0;

    if (!hasVoice && !hasStudents) {
      alert('请先选择曲目/上传干声或进行演唱评测后再分享。');
      return;
    }

    setShareLoading(true);
    showLoading(true, '正在准备分享数据...');

    try {
      let voiceUrl: string | null = null;
      let accompanimentUrl: string | null = null;
      let scoreImageUrl: string | null = null;

      // 来自教材库的分享免重复上传伴奏与乐谱（提速 10 倍）
      if (activeSong) {
        voiceUrl = `song:${activeSong.id}`;
        accompanimentUrl = activeSong.accompanimentUrl || null;
        scoreImageUrl = activeSong.scoreImageUrls[0] || null;
      } else {
        if (data.refBuffer) {
          setLoadingText('正在上传干声...');
          const wavBlob = audioBufferToWav(data.refBuffer);
          if (wavBlob.size > 50 * 1024 * 1024) {
            alert(`干声文件太大 (${(wavBlob.size / (1024 * 1024)).toFixed(2)}MB)，请使用较短的音频文件`);
            return;
          }
          voiceUrl = await uploadBlobToServer(wavBlob, 'voice.wav', 'voice');
        } else if (data.chunks.length > 0) {
          setLoadingText('正在上传录制数据...');
          const blob = new Blob(data.chunks, { type: 'audio/webm' });
          voiceUrl = await uploadBlobToServer(blob, 'voice.webm', 'voice');
        }

        if (!voiceUrl) {
          alert('干声上传失败，请重试');
          return;
        }

        if (data.accBuffer) {
          setLoadingText('正在上传伴奏...');
          const wavBlob = audioBufferToWav(data.accBuffer);
          if (wavBlob.size <= 50 * 1024 * 1024) {
            accompanimentUrl = await uploadBlobToServer(wavBlob, 'accompaniment.wav', 'accompaniment');
          }
        }

        const firstScore = scoreImages[0];
        if (firstScore) {
          if (firstScore.startsWith('http://') || firstScore.startsWith('https://')) {
            scoreImageUrl = firstScore;
          } else {
            setLoadingText('正在上传乐谱...');
            const res = await fetch(firstScore);
            const blob = await res.blob();
            scoreImageUrl = await uploadBlobToServer(blob, 'score.png', 'score');
          }
        }
      }

      // 上传学生演唱录音
      const scoresToShare: StudentScoreData[] = [];
      for (let i = 0; i < studentScoreData.length; i++) {
        const stu = studentScoreData[i];
        let remoteAudioUrl = stu.audioUrl;
        if (!remoteAudioUrl && stu.id) {
          const recordingBlob = data.studentAudioBlobs.get(stu.id);
          if (recordingBlob && recordingBlob.size > 0) {
            setLoadingText(`正在上传 ${stu.name} 的演唱录音...`);
            const ext = recordingBlob.type.includes('mp4')
              ? 'm4a'
              : recordingBlob.type.includes('ogg')
                ? 'ogg'
                : 'webm';
            const uploaded = await uploadBlobToServer(
              recordingBlob,
              `student_${i + 1}.${ext}`,
              'recording'
            );
            if (uploaded) remoteAudioUrl = uploaded;
          }
        }
        scoresToShare.push({
          ...stu,
          audioUrl: remoteAudioUrl,
        });
      }

      setStudentScoreData(scoresToShare);

      setLoadingText('正在生成分享链接...');
      const shareResponse = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voiceUrl,
          accompanimentUrl,
          scoreImageUrl,
          scores: scoresToShare,
          phrases: [],
          songId: activeSong?.id || null,
          songTitle,
        }),
      });

      const shareParseResult = await safeParseJSON(shareResponse);
      const shareId =
        typeof shareParseResult.data?.shareId === 'string' ? shareParseResult.data.shareId : null;

      if (shareParseResult.success && shareParseResult.data?.success && shareId) {
        const fullShareUrl = `${window.location.origin}/?share=${shareId}`;
        try {
          await navigator.clipboard.writeText(fullShareUrl);
          alert('分享链接已复制到剪贴板！（已包含学生演唱录音与完整画像）');
        } catch {
          alert(`分享链接：${fullShareUrl}`);
        }
      } else {
        const errorMsg =
          shareParseResult.error ||
          (typeof shareParseResult.data?.error === 'string' ? shareParseResult.data.error : '') ||
          '创建分享链接失败';
        alert(`分享失败: ${errorMsg}`);
      }
    } catch (error) {
      console.error('Share error:', error);
      alert('分享失败，请重试');
    } finally {
      showLoading(false);
      setShareLoading(false);
    }
  };

  // ================= 8. 生命周期 =================
  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((j) => {
        if (j.success) {
          setUser(j.user || null);
          setIsAdmin(Boolean(j.isAdmin));
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const initCanvas = (canvas: HTMLCanvasElement | null) => {
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }
    };
    initCanvas(desktopCanvasRef.current);
    initCanvas(mobileCanvasRef.current);

    const appData = appDataRef.current;

    const handleResize = () => {
      if (appData.refBuffer && !appData.isPlaying) {
        drawLoop(true);
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelDrawLoop();
      stopMicTracks();
      stopAudition();
      appData.mixer.stop();
      appData.studentLocalAudioUrls.forEach((url) => URL.revokeObjectURL(url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const shareId = urlParams.get('share');
    const songId = urlParams.get('song');
    if (shareId) {
      loadFromShare(shareId);
    } else if (songId) {
      loadFromTextbookSong(songId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (mobileTab === 'main' && appDataRef.current.refBuffer) {
      const timer = setTimeout(() => {
        drawLoop(!appDataRef.current.isPlaying);
      }, 80);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobileTab]);

  useEffect(() => {
    if (!portraitFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPortraitFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [portraitFullscreen]);

  const studentCount = studentScoreData.length;
  const currentPortraitStudent = studentScoreData[portraitStudentIndex] || studentScoreData[0];

  const getStudentPlaybackUrl = (score: StudentScoreData): string | undefined => {
    if (score.id) {
      const localUrl = appDataRef.current.studentLocalAudioUrls.get(score.id);
      if (localUrl) return localUrl;
    }
    return score.audioUrl;
  };

  const getStudentPortraitContext = (score?: StudentScoreData): StudentPortraitContext => {
    if (score?.id) {
      const ctx = appDataRef.current.studentPartContexts.get(score.id);
      if (ctx) return ctx;
    }
    return {
      melodyData: appDataRef.current.melodyData,
      refBuffer: appDataRef.current.refBuffer,
    };
  };

  const currentPortraitCtx = getStudentPortraitContext(currentPortraitStudent);
  const activeTypeMeta = activeSong
    ? LESSON_TYPE_META[activeSong.lessonType] || LESSON_TYPE_META.core_singing
    : null;

  return (
    <div className="flex h-screen overflow-hidden bg-[#121214] text-[#e0e0e0]">
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={user}
        isAdmin={isAdmin}
        onAuthChange={(u, adm) => {
          setUser(u);
          setIsAdmin(adm);
        }}
      />
      <LibraryDrawer
        open={libraryDrawerOpen}
        onClose={() => setLibraryDrawerOpen(false)}
        activeSongId={activeSong?.id}
        onSelectSong={(id) => loadFromTextbookSong(id)}
      />

      {/* Loading Overlay */}
      {loading && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 backdrop-blur-sm">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#333] border-t-[#0a84ff]"></div>
          <div className="mt-5 text-base font-bold text-white">{loadingText}</div>
        </div>
      )}

      {/* 隐藏文件选择框（桌面与移动端共用） */}
      <input
        ref={fileRefRef}
        type="file"
        accept="audio/*"
        onChange={handleRefUpload}
        className="hidden"
      />
      <input
        ref={filePart2Ref}
        type="file"
        accept="audio/*"
        onChange={handlePart2Upload}
        className="hidden"
      />
      <input
        ref={fileAccRef}
        type="file"
        accept="audio/*"
        onChange={handleAccUpload}
        className="hidden"
      />
      <input
        ref={fileScoreRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleScoreUpload}
        className="hidden"
      />

      {/* 桌面端左侧：课堂记录（全高） */}
      <div className="hidden md:flex h-full w-[320px] shrink-0 flex-col border-r border-[#333] bg-[#18181a]">
        <div className="border-b border-[#333] bg-[#1c1c1f] px-5 py-4">
          <div className="flex items-center justify-between text-base font-bold text-white">
            <span>课堂记录</span>
            <span className="text-[#0a84ff]">{studentCount} / 4</span>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLibraryDrawerOpen(true)}
              className="flex-1 rounded-lg border border-[#0a84ff]/45 bg-[#0a84ff]/15 px-2.5 py-1.5 text-xs font-bold text-[#58a6ff] hover:bg-[#0a84ff]/25 cursor-pointer"
            >
              📚 教材曲库
            </button>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="rounded-lg border border-[#3a3a42] bg-[#24242a] px-2.5 py-1.5 text-xs font-semibold text-[#ccc] hover:text-white cursor-pointer"
            >
              {user ? `👤 ${user.displayName || user.email.split('@')[0]}` : '📧 登录'}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-[15px] py-[15px]">
          {/* 声部叠录合唱合成成品播放器 */}
          {duetAudioUrl && (
            <div className="mb-4 rounded-xl border border-[#bf5af2]/50 bg-[#bf5af2]/12 p-3">
              <div className="flex items-center justify-between text-xs font-bold text-[#e2b8ff]">
                <span>🤝 双声部叠录合唱成品</span>
                <span className="text-[10px] text-[#bf5af2]">1+2 合成</span>
              </div>
              <p className="mt-1 text-[10px] text-[#bbb]">
                已将一声部与二声部学生真实演唱同步合成为完整合唱，可直接全班播放赏析：
              </p>
              <audio controls src={duetAudioUrl} className="mt-2 w-full" />
            </div>
          )}

          {studentCount === 0 ? (
            <div className="mt-[50px] text-center text-[13px] text-[#555]">
              暂无记录
              <br />
              可从「📚 教材曲库」选歌或手动上传开始
            </div>
          ) : (
            studentScoreData.map((score, idx) => (
              <StudentCard
                key={score.id || `${score.name}_${idx}`}
                score={score}
                audioSrc={getStudentPlaybackUrl(score)}
              />
            ))
          )}
        </div>

        <div className="border-t border-[#333] px-[15px] py-[15px] flex flex-col gap-2">
          <button
            onClick={handleExportOfflineHtml}
            disabled={!refLoaded || offlineExporting || isPlaying}
            className="w-full rounded-lg border border-[#30d158]/40 bg-[#30d158]/15 py-2.5 text-[13px] font-bold text-[#30d158] cursor-pointer hover:bg-[#30d158]/25 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            📦 导出离线版 HTML
          </button>
          <button
            onClick={handleShare}
            disabled={(studentCount === 0 && !refLoaded) || shareLoading || isPlaying}
            className="w-full rounded-lg border-none bg-[#0a84ff] py-2.5 text-[13px] text-white cursor-pointer hover:bg-[#0070e0] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            分享课堂
          </button>
          <button
            onClick={resetClassroom}
            className="w-full rounded-lg border-none bg-[#333] py-2.5 text-[13px] text-[#aaa] cursor-pointer hover:bg-[#444] transition-colors"
          >
            重置课堂
          </button>
        </div>
      </div>

      {/* 桌面端右侧整体：测评区 + 乐谱 + 演唱画像 */}
      <div className="hidden md:flex flex-1 flex-col min-h-0 min-w-0 overflow-y-auto">
        <div className="flex shrink-0 min-h-0">
          {/* 中间：主控台（测评区） */}
          <div className="flex flex-1 flex-col items-center overflow-y-auto min-h-0 min-w-0 p-3 border-r border-[#333]">
            <div className="w-full max-w-[1200px] rounded-2xl bg-[#1e1e20] p-4 shadow-[0_10px_40px_rgba(0,0,0,0.4)] border border-[#333]">
              {/* 顶部曲目与教材快捷栏 */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-base font-extrabold text-white">
                    🎹 智能声乐评测{' '}
                    <span className="rounded bg-[#333] px-1.5 py-0.5 text-[11px] font-normal text-[#aaa]">
                      V10.0
                    </span>
                  </span>

                  {activeSong ? (
                    <span className="flex items-center gap-1.5 rounded-lg border border-[#0a84ff]/35 bg-[#0a84ff]/12 px-2.5 py-1 text-xs font-semibold text-[#79bbff]">
                      <span>
                        {activeSong.bookCode} · 第{activeSong.unitNo}单元《{activeSong.title}》
                      </span>
                      {activeTypeMeta && (
                        <span
                          className="rounded px-1.5 py-0.2 text-[10px]"
                          style={{
                            color: activeTypeMeta.color,
                            background: activeTypeMeta.bg,
                          }}
                        >
                          {activeTypeMeta.label}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-xs text-[#888]">
                      当前：{refLoaded ? `《${songTitle}》（自由上传）` : '等待选歌或上传'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLibraryDrawerOpen(true)}
                    className="rounded-lg border border-[#0a84ff]/40 bg-[#0a84ff]/15 px-2.5 py-1 text-xs font-bold text-[#58a6ff] hover:bg-[#0a84ff]/25 cursor-pointer"
                  >
                    📚 切换教材曲
                  </button>
                  <Link
                    href="/library"
                    className="rounded-lg border border-[#36363e] bg-[#25252b] px-2.5 py-1 text-xs text-[#bbb] hover:text-white"
                  >
                    目录大厅
                  </Link>
                  {isAdmin && (
                    <Link
                      href="/admin"
                      className="rounded-lg border border-[#bf5af2]/40 bg-[#bf5af2]/12 px-2.5 py-1 text-xs text-[#d896ff] hover:bg-[#bf5af2]/22"
                    >
                      后台
                    </Link>
                  )}
                </div>
              </div>

              {activeSong?.teachingTips && (
                <div className="mb-3 rounded-lg border border-[#2f2f38] bg-[#16161b] px-3 py-1.5 text-[11px] text-[#aaa]">
                  💡 <strong className="text-[#ddd]">教学提示：</strong>
                  {activeSong.teachingTips}
                  {activeSong.keySignature && (
                    <span className="ml-2 text-[#64d2ff]">调号 {activeSong.keySignature}</span>
                  )}
                  {activeSong.timeSignature && (
                    <span className="ml-2 text-[#ffd60a]">拍号 {activeSong.timeSignature}</span>
                  )}
                </div>
              )}

              {/* 文件槽位区（教材模式也可随时点击槽位本地替换，并支持自由上传添加二声部） */}
              <div className="mb-3 grid grid-cols-3 gap-[10px]">
                <div
                  onClick={() => fileRefRef.current?.click()}
                  className={`track-slot ${refLoaded ? 'loaded' : ''}`}
                >
                  <span className="icon-status">{refLoaded ? '✅' : '🗣️'}</span>
                  <span className="slot-label">
                    {refLoaded
                      ? isTwoPart
                        ? '一声部干声就绪'
                        : '干声已就绪'
                      : '1. 干声(必选)'}
                  </span>
                  <span className="slot-desc">
                    {activeSong ? '教材已加载 · 点击可替换' : 'AI分析旋律'}
                  </span>
                </div>
                <div
                  onClick={() => fileAccRef.current?.click()}
                  className={`track-slot ${accLoaded ? 'loaded' : ''}`}
                >
                  <span className="icon-status">{accLoaded ? '✅' : '🎼'}</span>
                  <span className="slot-label">{accLoaded ? '伴奏已就绪' : '2. 伴奏(可选)'}</span>
                  <span className="slot-desc">同步混音播放</span>
                </div>
                <div
                  onClick={() => fileScoreRef.current?.click()}
                  className={`track-slot ${scoreImages.length > 0 ? 'loaded' : ''}`}
                >
                  <span className="icon-status">{scoreImages.length > 0 ? '✅' : '📄'}</span>
                  <span className="slot-label">
                    {scoreImages.length > 0
                      ? `乐谱已加载(${scoreImages.length}页)`
                      : '3. 乐谱(可选)'}
                  </span>
                  <span className="slot-desc">支持一次多选多页</span>
                </div>
              </div>

              {/* 二声部合唱控制栏（教材二声部自动出现，自由模式可一键添加二声部干声） */}
              {isTwoPart ? (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#bf5af2]/35 bg-[#bf5af2]/10 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-[#e2b8ff]">👥 二声部合唱模式：</span>
                    <button
                      type="button"
                      disabled={isPlaying}
                      onClick={() => switchActivePart('part1')}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer transition-colors ${
                        activePartId === 'part1'
                          ? 'bg-[#0a84ff] text-white'
                          : 'bg-[#25252c] text-[#aaa] hover:text-white'
                      }`}
                    >
                      评测一声部
                    </button>
                    <button
                      type="button"
                      disabled={isPlaying || !part2Loaded}
                      onClick={() => switchActivePart('part2')}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer transition-colors ${
                        activePartId === 'part2'
                          ? 'bg-[#bf5af2] text-white'
                          : 'bg-[#25252c] text-[#aaa] hover:text-white'
                      }`}
                    >
                      评测二声部
                    </button>
                    <button
                      type="button"
                      disabled={isPlaying}
                      onClick={() => filePart2Ref.current?.click()}
                      className="rounded-lg border border-[#444] bg-[#222228] px-2 py-1 text-[11px] text-[#bbb] hover:text-white cursor-pointer"
                    >
                      替换二声部干声
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={isPlaying}
                    onClick={toggleOverdubChoirMode}
                    className={`rounded-lg px-3 py-1 text-xs font-bold cursor-pointer transition-colors ${
                      overdubStage !== 'off' && overdubStage !== 'done'
                        ? 'bg-[#ffd60a] text-black'
                        : 'border border-[#ffd60a]/45 bg-[#ffd60a]/12 text-[#ffd60a] hover:bg-[#ffd60a]/22'
                    }`}
                  >
                    {overdubStage === 'ready_part1'
                      ? '🤝 叠录第1步：请录一声部（点击取消）'
                      : overdubStage === 'ready_part2'
                        ? '🤝 叠录第2步：请录二声部合声（点击取消）'
                        : '🤝 开启声部叠录合唱（单麦合声）'}
                  </button>
                </div>
              ) : (
                refLoaded && (
                  <div className="mb-3 flex items-center justify-end">
                    <button
                      type="button"
                      disabled={isPlaying}
                      onClick={() => filePart2Ref.current?.click()}
                      className="rounded-md border border-[#333] bg-[#1a1a1f] px-2.5 py-1 text-[11px] text-[#999] hover:border-[#bf5af2] hover:text-[#d896ff] cursor-pointer"
                    >
                      + 上传二声部干声（切换为二声部合唱模式）
                    </button>
                  </div>
                )
              )}

              {/* 统一「课前试听 & 原声/伴奏/分声部混音台」 */}
              <AudioMixerBar
                isTwoPart={isTwoPart}
                activePartId={activePartId}
                hasRef={refLoaded}
                hasAcc={accLoaded}
                hasDemo={demoLoaded}
                hasPart1={refLoaded}
                hasPart2={part2Loaded}
                isRecording={isPlaying}
                isAuditioning={isAuditioning}
                auditionTime={auditionTime}
                duration={trackDuration}
                volumes={mixerVolumes}
                onChangeVolume={handleChangeVolume}
                onToggleAudition={handleToggleAudition}
                onSeekAudition={handleSeekAudition}
                onApplyPreset={handleApplyTwoPartPreset}
              />

              {/* 实时旋律波形画布 */}
              <div className="relative mb-4 h-[215px] overflow-hidden rounded-xl border-2 border-[#333] bg-black">
                <canvas ref={desktopCanvasRef} className="block h-full w-full" />
                <div className="absolute right-[15px] top-[15px] text-right pointer-events-none">
                  <div
                    className="text-[32px] font-black text-[#30d158] transition-colors"
                    id="realtimeScore"
                  >
                    {realtimeScore}
                  </div>
                  <div className="mt-[5px] text-[13px] text-[#aaa]">{realtimeStatus}</div>
                </div>
                {overdubStage === 'ready_part2' && (
                  <div className="absolute left-3 top-3 rounded-lg bg-[#ffd60a]/90 px-2.5 py-1 text-xs font-bold text-black">
                    🤝 叠录模式：点击下方开始后将同步回放刚才的一声部录音，请二声部合声！
                  </div>
                )}
              </div>

              {/* 开始 / 结束按钮 */}
              <div className="grid grid-cols-2 gap-[15px]">
                <button
                  onClick={startSession}
                  disabled={!refLoaded || studentCount >= 4 || isPlaying}
                  className="btn btn-start"
                >
                  {overdubStage === 'ready_part1'
                    ? '🎙️ 叠录第1步：录制一声部'
                    : overdubStage === 'ready_part2'
                      ? '🎙️ 叠录第2步：合声录制二声部'
                      : `🎙️ 第 ${Math.min(studentCount + 1, 4)} 位同学${
                          isTwoPart ? `（${activePartId === 'part2' ? '二声部' : '一声部'}）` : ''
                        } (开始)`}
                </button>
                <button
                  onClick={stopSession}
                  disabled={!isPlaying}
                  className="btn btn-stop"
                >
                  ⏹ 结束评测
                </button>
              </div>
            </div>
          </div>

          {/* 右侧：多页乐谱视窗 */}
          <div className="w-[460px] shrink-0 flex flex-col bg-[#151517]">
            <div className="flex flex-1 flex-col border-b border-[#333] min-h-0">
              <div className="border-b border-[#333] bg-[#1c1c1f] px-6 py-[14px] flex items-center justify-between">
                <span className="font-bold text-base">
                  🎼 乐谱视窗
                  {scoreImages.length > 1 && (
                    <span className="ml-2 rounded bg-[#0a84ff]/20 px-1.5 py-0.5 text-[11px] font-semibold text-[#58a6ff]">
                      共 {scoreImages.length} 页
                    </span>
                  )}
                </span>
                <span className="text-[12px] text-[#666]">支持上下滚动翻页</span>
              </div>
              <div
                className="flex flex-1 flex-col gap-4 overflow-y-auto p-[20px] max-h-[600px]"
                style={{
                  backgroundImage: 'radial-gradient(#222 1px, transparent 1px)',
                  backgroundSize: '20px 20px',
                }}
              >
                {scoreImages.length > 0 ? (
                  scoreImages.map((imgUrl, idx) => (
                    <div key={`${idx}_${imgUrl.slice(0, 24)}`} className="relative">
                      {scoreImages.length > 1 && (
                        <div className="mb-1 text-[11px] font-semibold text-[#888]">
                          第 {idx + 1} / {scoreImages.length} 页
                        </div>
                      )}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imgUrl}
                        alt={`乐谱第${idx + 1}页`}
                        className="w-full rounded-lg shadow-[0_4px_10px_rgba(0,0,0,0.5)]"
                      />
                    </div>
                  ))
                ) : (
                  <div className="my-auto text-center text-[#555]">
                    未上传乐谱
                    <br />
                    <span className="text-[12px] text-[#444]">
                      可从「📚 教材曲库」载入或点击&quot;3. 乐谱&quot;上传（支持多页）
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 下半部分：演唱画像（单行紧凑头栏 + 真正可收起 + 全屏讲评） */}
        <div
          className={`flex flex-col border-t border-[#333] px-3 py-2 min-w-0 shrink-0 ${
            studentCount > 0 && portraitExpanded ? 'flex-1 min-h-[290px]' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#1c1c1f] border border-[#333] px-3 py-1.5">
            <div className="flex items-center gap-2 min-w-0 overflow-x-auto">
              <span className="text-sm font-bold text-white shrink-0">🎼 演唱画像</span>
              {studentCount > 0 ? (
                <div className="flex items-center gap-1.5">
                  {studentScoreData.map((s, i) => {
                    const active = i === portraitStudentIndex;
                    return (
                      <button
                        key={s.id || i}
                        type="button"
                        onClick={() => {
                          setPortraitStudentIndex(i);
                          setPortraitExpanded(true);
                        }}
                        className={`rounded-md px-2.5 py-0.5 text-xs font-semibold transition-colors cursor-pointer shrink-0 border ${
                          active
                            ? 'border-[#0a84ff] bg-[#0a84ff]/20 text-white'
                            : 'border-[#3a3a3f] bg-[#252529] text-[#aaa] hover:text-white'
                        }`}
                      >
                        {s.name} · <span style={{ color: s.rankColor }}>{s.total}分</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="text-xs text-[#666]">
                  完成演唱后在此展示音准错音画像与纠错定位
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {studentCount > 0 && (
                <button
                  type="button"
                  onClick={() => setPortraitExpanded((v) => !v)}
                  className="text-xs font-semibold text-[#0a84ff] hover:text-[#409cff] cursor-pointer px-1.5 py-0.5"
                >
                  {portraitExpanded ? '▲ 收起' : '▼ 展开画像'}
                </button>
              )}
            </div>
          </div>

          {studentCount > 0 && currentPortraitStudent && portraitExpanded && (
            <div className="mt-2 flex-1 rounded-xl bg-[#1e1e20] border border-[#333] p-2.5 overflow-hidden min-h-[220px] min-w-0">
              <SingingPortrait
                key={currentPortraitStudent.id || portraitStudentIndex}
                sampleData={currentPortraitStudent.sampleData || []}
                melodyData={currentPortraitCtx.melodyData}
                tolerance={activeTolerance}
                studentName={currentPortraitStudent.name}
                refBuffer={currentPortraitCtx.refBuffer}
                studentAudioUrl={getStudentPlaybackUrl(currentPortraitStudent)}
                timeOffset={currentPortraitStudent.timeOffset}
                onToggleFullscreen={() => setPortraitFullscreen(true)}
              />
            </div>
          )}
        </div>
      </div>

      {/* 大屏全屏讲评弹窗（桌面与移动端共用） */}
      {portraitFullscreen && currentPortraitStudent && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3 md:p-5 backdrop-blur-sm">
          <div className="flex flex-1 flex-col rounded-2xl border border-[#333] bg-[#18181b] p-3 md:p-4 min-h-0 overflow-hidden shadow-2xl">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2c30] pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-bold text-white">🎼 演唱画像 · 大屏讲评模式</span>
                <div className="flex items-center gap-1.5">
                  {studentScoreData.map((s, i) => {
                    const active = i === portraitStudentIndex;
                    return (
                      <button
                        key={s.id || i}
                        type="button"
                        onClick={() => setPortraitStudentIndex(i)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer border ${
                          active
                            ? 'border-[#0a84ff] bg-[#0a84ff]/20 text-white'
                            : 'border-[#3a3a3f] bg-[#252529] text-[#aaa] hover:text-white'
                        }`}
                      >
                        {s.name} · <span style={{ color: s.rankColor }}>{s.total}分</span>
                      </button>
                    );
                  })}
                </div>
                <span className="text-xs text-[#999]">
                  音准 <strong className="text-[#30d158]">{currentPortraitStudent.pitch}</strong> · 节奏{' '}
                  <strong className="text-[#0a84ff]">{currentPortraitStudent.rhythm}</strong> · 情绪{' '}
                  <strong className="text-[#ffd60a]">{currentPortraitStudent.emotion}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPortraitFullscreen(false)}
                className="rounded-lg border border-[#444] bg-[#2a2a2e] px-3 py-1 text-xs font-semibold text-white hover:bg-[#3a3a40] cursor-pointer"
              >
                ✕ 关闭全屏 (ESC)
              </button>
            </div>
            <div className="flex-1 min-h-0 min-w-0">
              <SingingPortrait
                key={`fs_${currentPortraitStudent.id || portraitStudentIndex}`}
                sampleData={currentPortraitStudent.sampleData || []}
                melodyData={currentPortraitCtx.melodyData}
                tolerance={activeTolerance}
                studentName={currentPortraitStudent.name}
                refBuffer={currentPortraitCtx.refBuffer}
                studentAudioUrl={getStudentPlaybackUrl(currentPortraitStudent)}
                timeOffset={currentPortraitStudent.timeOffset}
                isFullscreen
                onToggleFullscreen={() => setPortraitFullscreen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* 移动端视图 */}
      <div className="md:hidden fixed inset-0 flex flex-col bg-[#121214]">
        <div className="flex-1 overflow-y-auto pb-[70px]">
          <div className={`p-3 ${mobileTab === 'main' ? '' : 'hidden'}`}>
            <div className="rounded-2xl bg-[#1e1e20] p-3.5 border border-[#333]">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-white">
                  🎹 智声评 <span className="rounded bg-[#333] px-1 text-[10px] text-[#aaa]">V10</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLibraryDrawerOpen(true)}
                    className="rounded-md bg-[#0a84ff]/20 px-2 py-1 text-[11px] font-bold text-[#58a6ff]"
                  >
                    📚 教材库
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="rounded-md bg-[#2a2a30] px-2 py-1 text-[11px] text-[#ccc]"
                  >
                    {user ? '👤' : '登录'}
                  </button>
                </div>
              </div>

              {activeSong && (
                <div className="mb-2.5 rounded-lg bg-[#0a84ff]/12 px-2.5 py-1 text-[11px] text-[#79bbff]">
                  📚 {activeSong.bookCode} ·《{activeSong.title}》
                </div>
              )}

              <div className="mb-3 grid grid-cols-3 gap-2">
                <div
                  onClick={() => fileRefRef.current?.click()}
                  className={`track-slot ${refLoaded ? 'loaded' : ''}`}
                >
                  <span className="icon-status text-base">{refLoaded ? '✅' : '🗣️'}</span>
                  <span className="slot-label text-[11px]">{refLoaded ? '干声' : '1.干声'}</span>
                  <span className="slot-desc text-[9px]">必选</span>
                </div>
                <div
                  onClick={() => fileAccRef.current?.click()}
                  className={`track-slot ${accLoaded ? 'loaded' : ''}`}
                >
                  <span className="icon-status text-base">{accLoaded ? '✅' : '🎼'}</span>
                  <span className="slot-label text-[11px]">{accLoaded ? '伴奏' : '2.伴奏'}</span>
                  <span className="slot-desc text-[9px]">可选</span>
                </div>
                <div
                  onClick={() => fileScoreRef.current?.click()}
                  className={`track-slot ${scoreImages.length > 0 ? 'loaded' : ''}`}
                >
                  <span className="icon-status text-base">{scoreImages.length > 0 ? '✅' : '📄'}</span>
                  <span className="slot-label text-[11px]">
                    {scoreImages.length > 0 ? `乐谱(${scoreImages.length})` : '3.乐谱'}
                  </span>
                  <span className="slot-desc text-[9px]">可选</span>
                </div>
              </div>

              {isTwoPart && (
                <div className="mb-2.5 flex flex-wrap items-center gap-1.5 rounded-lg bg-[#bf5af2]/12 p-2">
                  <button
                    type="button"
                    disabled={isPlaying}
                    onClick={() => switchActivePart('part1')}
                    className={`rounded px-2 py-1 text-[11px] font-bold ${
                      activePartId === 'part1' ? 'bg-[#0a84ff] text-white' : 'bg-[#26262c] text-[#aaa]'
                    }`}
                  >
                    一声部
                  </button>
                  <button
                    type="button"
                    disabled={isPlaying || !part2Loaded}
                    onClick={() => switchActivePart('part2')}
                    className={`rounded px-2 py-1 text-[11px] font-bold ${
                      activePartId === 'part2' ? 'bg-[#bf5af2] text-white' : 'bg-[#26262c] text-[#aaa]'
                    }`}
                  >
                    二声部
                  </button>
                  <button
                    type="button"
                    disabled={isPlaying}
                    onClick={toggleOverdubChoirMode}
                    className="ml-auto rounded bg-[#ffd60a]/20 px-2 py-1 text-[10px] font-bold text-[#ffd60a]"
                  >
                    {overdubStage === 'ready_part1'
                      ? '叠录1声部'
                      : overdubStage === 'ready_part2'
                        ? '叠录2声部'
                        : '🤝 叠录合唱'}
                  </button>
                </div>
              )}

              <AudioMixerBar
                compact
                isTwoPart={isTwoPart}
                activePartId={activePartId}
                hasRef={refLoaded}
                hasAcc={accLoaded}
                hasDemo={demoLoaded}
                hasPart1={refLoaded}
                hasPart2={part2Loaded}
                isRecording={isPlaying}
                isAuditioning={isAuditioning}
                auditionTime={auditionTime}
                duration={trackDuration}
                volumes={mixerVolumes}
                onChangeVolume={handleChangeVolume}
                onToggleAudition={handleToggleAudition}
                onSeekAudition={handleSeekAudition}
                onApplyPreset={handleApplyTwoPartPreset}
              />

              <div className="relative h-[160px] mb-3 rounded-xl border-2 border-[#333] bg-black">
                <canvas ref={mobileCanvasRef} className="block h-full w-full" />
                <div className="absolute right-2 top-2 text-right">
                  <div className="text-[22px] font-black text-[#30d158]">{realtimeScore}</div>
                  <div className="text-[10px] text-[#aaa]">{realtimeStatus}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={startSession}
                  disabled={!refLoaded || studentCount >= 4 || isPlaying}
                  className="btn btn-start py-3 text-sm"
                >
                  🎙️ 第 {Math.min(studentCount + 1, 4)} 位
                </button>
                <button
                  onClick={stopSession}
                  disabled={!isPlaying}
                  className="btn btn-stop py-3 text-sm"
                >
                  ⏹ 结束
                </button>
              </div>

              {refLoaded && (
                <button
                  onClick={handleExportOfflineHtml}
                  disabled={offlineExporting || isPlaying}
                  className="mt-2 w-full rounded-lg border border-[#30d158]/40 bg-[#30d158]/15 py-2.5 text-xs font-bold text-[#30d158] disabled:opacity-40"
                >
                  📦 导出离线版 HTML（课室免联网）
                </button>
              )}

              {/* 移动端演唱画像区域 */}
              <div className="mt-3 rounded-xl bg-[#1e1e20] border border-[#333] p-2">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-white">🎼 演唱画像</span>
                  {studentCount > 0 && (
                    <select
                      value={portraitStudentIndex}
                      onChange={(e) => setPortraitStudentIndex(Number(e.target.value))}
                      className="text-xs bg-[#2a2a2d] border border-[#444] rounded px-1 py-0.5 text-white"
                    >
                      {studentScoreData.map((s, i) => (
                        <option key={s.id || i} value={i}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {studentCount > 0 && currentPortraitStudent ? (
                  <div className="h-[340px]">
                    <SingingPortrait
                      key={`m_${currentPortraitStudent.id || portraitStudentIndex}`}
                      sampleData={currentPortraitStudent.sampleData || []}
                      melodyData={currentPortraitCtx.melodyData}
                      tolerance={activeTolerance}
                      studentName={currentPortraitStudent.name}
                      refBuffer={currentPortraitCtx.refBuffer}
                      studentAudioUrl={getStudentPlaybackUrl(currentPortraitStudent)}
                      timeOffset={currentPortraitStudent.timeOffset}
                      onToggleFullscreen={() => setPortraitFullscreen(true)}
                    />
                  </div>
                ) : (
                  <div className="h-[80px] flex items-center justify-center text-[#666] text-xs">
                    暂无演唱数据
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 移动端课堂记录视图 */}
          {mobileTab === 'records' && (
            <div className="p-3">
              <div className="rounded-2xl bg-[#1e1e20] p-4 border border-[#333]">
                <div className="flex items-center justify-between mb-3">
                  <span className="font-bold text-sm">📋 课堂记录</span>
                  <span className="text-[#0a84ff] text-xs">{studentCount} / 4</span>
                </div>
                {duetAudioUrl && (
                  <div className="mb-3 rounded-xl border border-[#bf5af2]/45 bg-[#bf5af2]/12 p-3">
                    <div className="text-xs font-bold text-[#e2b8ff]">🤝 双声部叠录合唱成品</div>
                    <audio controls src={duetAudioUrl} className="mt-2 w-full" />
                  </div>
                )}
                <div className="space-y-3">
                  {studentCount === 0 ? (
                    <div className="text-center text-[#555] text-xs py-8">暂无记录</div>
                  ) : (
                    studentScoreData.map((score, idx) => (
                      <StudentCard
                        key={score.id || `${score.name}_${idx}`}
                        score={score}
                        audioSrc={getStudentPlaybackUrl(score)}
                      />
                    ))
                  )}
                </div>
                <div className="mt-4 flex flex-col gap-2">
                  <button
                    onClick={handleExportOfflineHtml}
                    disabled={!refLoaded || offlineExporting || isPlaying}
                    className="w-full border border-[#30d158]/40 bg-[#30d158]/15 text-[#30d158] font-bold py-3 rounded-lg text-sm disabled:opacity-40"
                  >
                    📦 导出离线版 HTML
                  </button>
                  <button
                    onClick={handleShare}
                    disabled={(studentCount === 0 && !refLoaded) || shareLoading || isPlaying}
                    className="w-full bg-[#0a84ff] text-white py-3 rounded-lg text-sm disabled:opacity-50"
                  >
                    分享课堂
                  </button>
                  <button
                    onClick={resetClassroom}
                    className="w-full bg-[#333] text-[#aaa] py-3 rounded-lg text-sm"
                  >
                    重置课堂
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 移动端多页乐谱视窗视图 */}
          {mobileTab === 'score' && (
            <div className="p-3 h-full">
              <div className="rounded-2xl bg-[#1e1e20] p-4 border border-[#333] h-full">
                <div className="flex items-center justify-between mb-3">
                  <span className="font-bold text-sm">
                    🎼 乐谱视窗{scoreImages.length > 1 ? `（${scoreImages.length}页）` : ''}
                  </span>
                </div>
                <div
                  className="overflow-y-auto rounded-lg space-y-3"
                  style={{
                    backgroundImage: 'radial-gradient(#222 1px, transparent 1px)',
                    backgroundSize: '16px 16px',
                    maxHeight: 'calc(100vh - 180px)',
                  }}
                >
                  {scoreImages.length > 0 ? (
                    scoreImages.map((imgUrl, idx) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={idx}
                        src={imgUrl}
                        alt={`乐谱第${idx + 1}页`}
                        className="w-full rounded-lg"
                      />
                    ))
                  ) : (
                    <div className="text-center text-[#555] text-xs py-12">
                      未上传乐谱
                      <br />
                      <span className="text-[10px] text-[#444]">请点击&quot;3. 乐谱&quot;加载</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 移动端底部标签栏 */}
        <div className="fixed bottom-0 left-0 right-0 bg-[#1c1c1f] border-t border-[#333] flex">
          <button
            onClick={() => setMobileTab('main')}
            className={`flex-1 py-3 text-center text-xs ${
              mobileTab === 'main' ? 'text-[#0a84ff] border-t-2 border-[#0a84ff]' : 'text-[#666]'
            }`}
          >
            <div className="text-base mb-0.5">🎹</div>
            主控台
          </button>
          <button
            onClick={() => setMobileTab('records')}
            className={`flex-1 py-3 text-center text-xs ${
              mobileTab === 'records' ? 'text-[#0a84ff] border-t-2 border-[#0a84ff]' : 'text-[#666]'
            }`}
          >
            <div className="text-base mb-0.5">📋</div>
            课堂记录
          </button>
          <button
            onClick={() => setMobileTab('score')}
            className={`flex-1 py-3 text-center text-xs ${
              mobileTab === 'score' ? 'text-[#0a84ff] border-t-2 border-[#0a84ff]' : 'text-[#666]'
            }`}
          >
            <div className="text-base mb-0.5">🎼</div>
            乐谱视窗
          </button>
        </div>
      </div>
    </div>
  );
}

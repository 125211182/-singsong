'use client';

import { useEffect, useRef, useState } from 'react';
import SingingPortrait from '@/components/SingingPortrait';
import StudentCard from '@/components/StudentCard';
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
  generateOfflineHtmlPackage,
  triggerHtmlDownload,
} from '@/lib/offline-html-exporter';

interface AppData {
  ctx: AudioContext | null;
  analyser: AnalyserNode | null;
  refBuffer: AudioBuffer | null;
  refFile: Blob | null;
  accBuffer: AudioBuffer | null;
  accFile: Blob | null;
  melodyData: MelodyPoint[];
  isPlaying: boolean;
  startTime: number;
  sampleData: SampleData[];
  currentSource: AudioBufferSourceNode | null;
  micStream: MediaStream | null;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  rafId: number | null;
  studentAudioBlobs: Map<string, Blob>;
  studentLocalAudioUrls: Map<string, string>;
}

export default function Home() {
  const desktopCanvasRef = useRef<HTMLCanvasElement>(null);
  const mobileCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileRefRef = useRef<HTMLInputElement>(null);
  const fileAccRef = useRef<HTMLInputElement>(null);
  const fileScoreRef = useRef<HTMLInputElement>(null);

  const appDataRef = useRef<AppData>({
    ctx: null,
    analyser: null,
    refBuffer: null,
    refFile: null,
    accBuffer: null,
    accFile: null,
    melodyData: [],
    isPlaying: false,
    startTime: 0,
    sampleData: [],
    currentSource: null,
    micStream: null,
    recorder: null,
    chunks: [],
    rafId: null,
    studentAudioBlobs: new Map(),
    studentLocalAudioUrls: new Map(),
  });

  // 状态
  const [realtimeScore, setRealtimeScore] = useState('--');
  const [realtimeStatus, setRealtimeStatus] = useState('Ready');
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('Processing...');
  const [studentScoreData, setStudentScoreData] = useState<StudentScoreData[]>([]);
  const [refLoaded, setRefLoaded] = useState(false);
  const [accLoaded, setAccLoaded] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [scoreImage, setScoreImage] = useState<string | null>(null);
  const [songTitle, setSongTitle] = useState('课堂曲目');
  const [shareLoading, setShareLoading] = useState(false);
  const [offlineExporting, setOfflineExporting] = useState(false);
  const [portraitStudentIndex, setPortraitStudentIndex] = useState(0);
  const [mobileTab, setMobileTab] = useState<'main' | 'records' | 'score'>('main');
  const [portraitExpanded, setPortraitExpanded] = useState(false);
  const [portraitFullscreen, setPortraitFullscreen] = useState(false);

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

    // 绘制参考旋律线
    const centerX = w / 3;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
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

          if (normDiff < CONFIG.tolerance) {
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

    // 仅在录制播放中持续循环，预览模式绘制一帧即可，避免空转耗电
    if (!preview && data.isPlaying) {
      data.rafId = requestAnimationFrame(() => drawLoop(false));
    }
  };

  // ================= 3. 文件上传处理 =================
  const loadFile = async (file: File | null, type: 'ref' | 'acc', updateTitle = true) => {
    if (!file) return;

    showLoading(true, '正在分析音频...');
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = appDataRef.current.ctx || new AudioCtx();

    try {
      const ab = await file.arrayBuffer();
      const buffer = await ctx.decodeAudioData(ab);

      appDataRef.current.ctx = ctx;
      if (type === 'ref') {
        const melodyData = extractMelody(buffer);
        appDataRef.current.refBuffer = buffer;
        appDataRef.current.refFile = file;
        appDataRef.current.melodyData = melodyData;
        if (updateTitle && file.name) {
          setSongTitle(extractSongTitleFromFileName(file.name));
        }
        setRefLoaded(true);
        setTimeout(() => drawLoop(true), 80);
      } else {
        appDataRef.current.accBuffer = buffer;
        appDataRef.current.accFile = file;
        setAccLoaded(true);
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

  const handleAccUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    loadFile(file, 'acc', false);
    e.target.value = '';
  };

  const handleScoreUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      setScoreImage(evt.target?.result as string);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // ================= 4. 开始 / 结束评测 =================
  const startSession = async () => {
    const data = appDataRef.current;
    if (data.isPlaying || studentScoreData.length >= 4) return;
    if (!data.ctx || !data.refBuffer) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      alert('当前浏览器环境不支持调用麦克风，请使用 HTTPS 站点或 Chrome / Edge 浏览器。');
      return;
    }

    if (data.ctx.state === 'suspended') {
      await data.ctx.resume();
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
      const micSource = data.ctx.createMediaStreamSource(stream);
      const analyser = data.ctx.createAnalyser();
      analyser.fftSize = 2048;
      micSource.connect(analyser);

      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.start();

      const source = data.ctx.createBufferSource();
      source.buffer = data.accBuffer || data.refBuffer;
      source.connect(data.ctx.destination);
      source.start(0);

      data.micStream = stream;
      data.analyser = analyser;
      data.recorder = recorder;
      data.chunks = chunks;
      data.currentSource = source;
      data.startTime = data.ctx.currentTime;
      data.isPlaying = true;
      data.sampleData = [];

      setIsPlaying(true);
      setRealtimeStatus('Recording...');
      setRealtimeScore('--');

      source.onended = stopSession;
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

    if (data.currentSource) {
      try {
        data.currentSource.onended = null;
        data.currentSource.stop();
      } catch {
        // 音频已自然播放结束时忽略 InvalidStateError
      }
      data.currentSource = null;
    }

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

  const finalizeEvaluation = (capturedSamples: SampleData[], blob: Blob) => {
    const data = appDataRef.current;
    const result = calculateBalancedScoreData(capturedSamples, data.melodyData);
    if (!result) {
      alert('未检测到有效演唱声音，请检查麦克风输入后重试。');
      return;
    }

    setStudentScoreData((prev) => {
      const nextIndex = prev.length;
      const id = `stu_${Date.now()}_${nextIndex}`;
      const name = `同学 ${String.fromCharCode(65 + nextIndex)}`;
      const rankInfo = getRankInfo(result.total);

      // 保存录音 Blob 与本地回放 URL（分享时可上传至云端持久化）
      data.studentAudioBlobs.set(id, blob);
      const localUrl = URL.createObjectURL(blob);
      data.studentLocalAudioUrls.set(id, localUrl);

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

      return [newScore, ...prev];
    });

    setPortraitStudentIndex(0);
    setPortraitExpanded(true);
  };

  const resetClassroom = () => {
    if (appDataRef.current.isPlaying) {
      stopSession();
    }
    if (!confirm('确定要清空记录吗？')) return;
    const data = appDataRef.current;
    data.studentLocalAudioUrls.forEach((url) => URL.revokeObjectURL(url));
    data.studentLocalAudioUrls.clear();
    data.studentAudioBlobs.clear();
    data.sampleData = [];

    setStudentScoreData([]);
    setPortraitStudentIndex(0);
    setPortraitExpanded(false);
    setPortraitFullscreen(false);
    setRealtimeScore('--');
    setRealtimeStatus('Ready');
  };

  // ================= 5. 导出离线课堂 HTML =================
  const handleExportOfflineHtml = async () => {
    const data = appDataRef.current;
    if (!data.refBuffer) {
      alert('请先上传「1. 干声(必选)」后再导出离线课堂包。');
      return;
    }

    const inputTitle = window.prompt(
      '请输入离线课堂包的曲目名称（将作为离线 HTML 的标题和文件名）：',
      songTitle
    );
    if (inputTitle === null) return; // 用户取消
    const finalTitle = inputTitle.trim() || songTitle || '课堂曲目';
    setSongTitle(finalTitle);

    setOfflineExporting(true);
    showLoading(true, '正在准备离线课堂 HTML...');

    try {
      const pkg = await generateOfflineHtmlPackage({
        songTitle: finalTitle,
        refBuffer: data.refBuffer,
        refFile: data.refFile,
        accBuffer: data.accBuffer,
        accFile: data.accFile,
        scoreImage,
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

  // ================= 6. 云端分享与恢复 =================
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
            };
          }
        | undefined;

      if (parseRes.success && result?.success && result.data) {
        const { voiceUrl, accompanimentUrl, scoreImageUrl, scores } = result.data;

        if (voiceUrl) {
          setLoadingText('正在加载干声...');
          const audioResponse = await fetch(voiceUrl);
          const audioBlob = await audioResponse.blob();
          const audioFile = new File([audioBlob], 'ref_audio.wav', { type: audioBlob.type || 'audio/wav' });
          await loadFile(audioFile, 'ref', false);
        }

        if (accompanimentUrl) {
          setLoadingText('正在加载伴奏...');
          const audioResponse = await fetch(accompanimentUrl);
          const audioBlob = await audioResponse.blob();
          const audioFile = new File([audioBlob], 'acc_audio.wav', { type: audioBlob.type || 'audio/wav' });
          await loadFile(audioFile, 'acc', false);
        }

        if (scoreImageUrl) {
          setScoreImage(scoreImageUrl);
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
      alert('请先上传干声或进行演唱评测后再分享。');
      return;
    }

    setShareLoading(true);
    showLoading(true, '正在准备分享数据...');

    try {
      // 1. 上传干声
      let voiceUrl: string | null = null;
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

      // 2. 上传伴奏
      let accompanimentUrl: string | null = null;
      if (data.accBuffer) {
        setLoadingText('正在上传伴奏...');
        const wavBlob = audioBufferToWav(data.accBuffer);
        if (wavBlob.size <= 50 * 1024 * 1024) {
          accompanimentUrl = await uploadBlobToServer(wavBlob, 'accompaniment.wav', 'accompaniment');
        }
      }

      // 3. 上传乐谱图片
      let scoreImageUrl: string | null = null;
      if (scoreImage) {
        if (scoreImage.startsWith('http://') || scoreImage.startsWith('https://')) {
          scoreImageUrl = scoreImage;
        } else {
          setLoadingText('正在上传乐谱...');
          const res = await fetch(scoreImage);
          const blob = await res.blob();
          scoreImageUrl = await uploadBlobToServer(blob, 'score.png', 'score');
        }
      }

      // 4. 上传每位学生的录音 Blob（修复分享后无法回放学生原声的问题）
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

      // 同步回状态，避免再次分享时重复上传录音
      setStudentScoreData(scoresToShare);

      // 5. 创建分享链接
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

  // ================= 7. 生命周期 =================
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
      appData.studentLocalAudioUrls.forEach((url) => URL.revokeObjectURL(url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const shareId = urlParams.get('share');
    if (shareId) {
      loadFromShare(shareId);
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

  return (
    <div className="flex h-screen overflow-hidden bg-[#121214] text-[#e0e0e0]">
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
        onChange={handleScoreUpload}
        className="hidden"
      />

      {/* 桌面端左侧：课堂记录（全高） */}
      <div className="hidden md:flex h-full w-[320px] shrink-0 flex-col border-r border-[#333] bg-[#18181a]">
        <div className="border-b border-[#333] bg-[#1c1c1f] px-5 py-5">
          <div className="flex items-center justify-between text-base font-bold text-white">
            <span>课堂记录</span>
            <span className="text-[#0a84ff]">{studentCount} / 4</span>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-[15px] py-[15px]">
          {studentCount === 0 ? (
            <div className="mt-[50px] text-center text-[13px] text-[#555]">
              暂无记录<br />请在中间区域开始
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
            className="w-full rounded-lg border border-[#30d158]/40 bg-[#30d158]/15 py-3 text-[14px] font-bold text-[#30d158] cursor-pointer hover:bg-[#30d158]/25 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            📦 导出离线版 HTML
          </button>
          <button
            onClick={handleShare}
            disabled={(studentCount === 0 && !refLoaded) || shareLoading || isPlaying}
            className="w-full rounded-lg border-none bg-[#0a84ff] py-3 text-[14px] text-white cursor-pointer hover:bg-[#0070e0] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            分享课堂
          </button>
          <button
            onClick={resetClassroom}
            className="w-full rounded-lg border-none bg-[#333] py-3 text-[14px] text-[#aaa] cursor-pointer hover:bg-[#444] transition-colors"
          >
            重置课堂
          </button>
        </div>
      </div>

      {/* 桌面端右侧整体：测评区 + 乐谱 + 演唱画像 */}
      <div className="hidden md:flex flex-1 flex-col min-h-0 min-w-0 overflow-y-auto">
        <div className="flex shrink-0 min-h-0">
          {/* 中间：主控台（测评区） */}
          <div className="flex flex-1 flex-col items-center overflow-y-auto min-h-0 min-w-0 p-5 border-r border-[#333] md:p-3">
            <div className="w-full max-w-[1200px] rounded-2xl bg-[#1e1e20] p-5 shadow-[0_10px_40px_rgba(0,0,0,0.4)] border border-[#333]">
              <h2 className="mb-5 flex items-center justify-between text-lg">
                <span>
                  🎹 智能声乐评测{' '}
                  <span
                    style={{
                      fontSize: '12px',
                      background: '#333',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      color: '#aaa',
                    }}
                  >
                    V9.0
                  </span>
                </span>
                <span className="text-base font-bold text-[#0a84ff]">
                  {refLoaded
                    ? studentCount >= 4
                      ? '本轮已完成 4 位同学'
                      : `当前: 第 ${studentCount + 1} 位同学`
                    : '等待文件'}
                </span>
              </h2>

              <div className="mb-5 grid grid-cols-3 gap-[10px]">
                <div
                  onClick={() => fileRefRef.current?.click()}
                  className={`track-slot ${refLoaded ? 'loaded' : ''}`}
                >
                  <span className="icon-status">{refLoaded ? '✅' : '🗣️'}</span>
                  <span className="slot-label">{refLoaded ? '干声已就绪' : '1. 干声(必选)'}</span>
                  <span className="slot-desc">AI分析旋律</span>
                </div>
                <div
                  onClick={() => fileAccRef.current?.click()}
                  className={`track-slot ${accLoaded ? 'loaded' : ''}`}
                >
                  <span className="icon-status">{accLoaded ? '✅' : '🎼'}</span>
                  <span className="slot-label">{accLoaded ? '伴奏已就绪' : '2. 伴奏(可选)'}</span>
                  <span className="slot-desc">背景播放</span>
                </div>
                <div
                  onClick={() => fileScoreRef.current?.click()}
                  className={`track-slot ${scoreImage ? 'loaded' : ''}`}
                >
                  <span className="icon-status">{scoreImage ? '✅' : '📄'}</span>
                  <span className="slot-label">{scoreImage ? '乐谱已加载' : '3. 乐谱(可选)'}</span>
                  <span className="slot-desc">右侧显示</span>
                </div>
              </div>

              <div className="relative mb-5 h-[240px] overflow-hidden rounded-xl border-2 border-[#333] bg-black">
                <canvas ref={desktopCanvasRef} className="block h-full w-full" />
                <div className="absolute right-[15px] top-[15px] text-right pointer-events-none">
                  <div className="text-[32px] font-black text-[#30d158] transition-colors" id="realtimeScore">
                    {realtimeScore}
                  </div>
                  <div className="mt-[5px] text-[14px] text-[#aaa]">{realtimeStatus}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-[15px]">
                <button
                  onClick={startSession}
                  disabled={!refLoaded || studentCount >= 4 || isPlaying}
                  className="btn btn-start"
                >
                  🎙️ 第 {Math.min(studentCount + 1, 4)} 位同学 (开始)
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

          {/* 右侧：乐谱视窗 */}
          <div className="w-[460px] shrink-0 flex flex-col bg-[#151517]">
            <div className="flex flex-1 flex-col border-b border-[#333] min-h-0">
              <div className="border-b border-[#333] bg-[#1c1c1f] px-8 py-[15px] flex items-center justify-between">
                <span className="font-bold text-lg">🎼 乐谱视窗</span>
                <span className="text-[12px] text-[#666]">支持滚动查看</span>
              </div>
              <div
                className="flex flex-1 flex-col overflow-y-auto p-[25px]"
                style={{
                  backgroundImage: 'radial-gradient(#222 1px, transparent 1px)',
                  backgroundSize: '20px 20px',
                }}
              >
                {scoreImage ? (
                  <img
                    src={scoreImage}
                    alt="Sheet Music"
                    className="my-auto w-full rounded-lg shadow-[0_4px_10px_rgba(0,0,0,0.5)]"
                  />
                ) : (
                  <div className="my-auto text-center text-[#555]">
                    未上传乐谱<br />
                    <span className="text-[12px] text-[#444]">请点击&quot;3. 乐谱&quot;加载图片</span>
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
                <span className="text-xs text-[#666]">完成演唱后在此展示音准错音画像与纠错定位</span>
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
                melodyData={appDataRef.current.melodyData}
                tolerance={CONFIG.tolerance}
                studentName={currentPortraitStudent.name}
                refBuffer={appDataRef.current.refBuffer}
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
                melodyData={appDataRef.current.melodyData}
                tolerance={CONFIG.tolerance}
                studentName={currentPortraitStudent.name}
                refBuffer={appDataRef.current.refBuffer}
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
            <div className="rounded-2xl bg-[#1e1e20] p-4 border border-[#333]">
              <h2 className="mb-3 flex items-center justify-between text-sm font-bold">
                <span>
                  🎹 智能声乐评测{' '}
                  <span
                    style={{
                      fontSize: '10px',
                      background: '#333',
                      padding: '2px 4px',
                      borderRadius: '4px',
                      color: '#aaa',
                    }}
                  >
                    V9.0
                  </span>
                </span>
                <span className="text-[#0a84ff] text-xs">
                  {refLoaded ? `第 ${Math.min(studentCount + 1, 4)} 位` : '等待文件'}
                </span>
              </h2>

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
                  className={`track-slot ${scoreImage ? 'loaded' : ''}`}
                >
                  <span className="icon-status text-base">{scoreImage ? '✅' : '📄'}</span>
                  <span className="slot-label text-[11px]">{scoreImage ? '乐谱' : '3.乐谱'}</span>
                  <span className="slot-desc text-[9px]">可选</span>
                </div>
              </div>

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
                      melodyData={appDataRef.current.melodyData}
                      tolerance={CONFIG.tolerance}
                      studentName={currentPortraitStudent.name}
                      refBuffer={appDataRef.current.refBuffer}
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

          {/* 移动端乐谱视窗视图 */}
          {mobileTab === 'score' && (
            <div className="p-3 h-full">
              <div className="rounded-2xl bg-[#1e1e20] p-4 border border-[#333] h-full">
                <div className="flex items-center justify-between mb-3">
                  <span className="font-bold text-sm">🎼 乐谱视窗</span>
                </div>
                <div
                  className="overflow-y-auto rounded-lg"
                  style={{
                    backgroundImage: 'radial-gradient(#222 1px, transparent 1px)',
                    backgroundSize: '16px 16px',
                    maxHeight: 'calc(100vh - 180px)',
                  }}
                >
                  {scoreImage ? (
                    <img src={scoreImage} alt="乐谱" className="w-full rounded-lg" />
                  ) : (
                    <div className="text-center text-[#555] text-xs py-12">
                      未上传乐谱<br />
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

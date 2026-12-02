// ================= 核心音频分析、评分与评语引擎 =================
// 纯计算模块，供在线版页面与离线 HTML 导出共享口径

export const CONFIG = {
  scrollSpeed: 100,
  analyzePrecision: 0.05, // 旋律提取与节奏情绪重采样步长（秒，20Hz）
  tolerance: 1.8, // 音准容错值（半音）：配合自动时间对齐，兼顾区分度与课堂宽容度
  minVol: 0.015, // 范唱干声提取音量阈值
  voiceVolThreshold: 0.01, // 学生发声检测音量阈值
} as const;

export interface RankInfo {
  lv: number; // 等级 = 总分（一分一级）
  title: string; // 荣誉称号
  color: string; // 随分数渐变的颜色
  nextTitle?: string; // 下一称号
  nextTitleAt?: number; // 晋升下一称号所需分数
}

export interface MelodyPoint {
  time: number;
  midi: number;
  vol: number;
}

export interface SampleData {
  time: number;
  volume: number;
  hasPitch: boolean;
  isHit: boolean;
  pitchDiff?: number;
  midi?: number;
  hasNote?: boolean; // 对齐后该时刻旋律上是否有标准音符
}

export interface PhraseScore {
  id: number;
  startTime: number;
  endTime: number;
  pitch: number;
  rhythm: number;
  emotion: number;
}

export interface ScoreComments {
  overall: string;
  pitch: string;
  rhythm: string;
  emotion: string;
}

export interface StudentScoreData {
  id?: string;
  name: string;
  total: number;
  pitch: number;
  rhythm: number;
  emotion: number;
  rank: string;
  rankColor: string;
  rankTitle?: string;
  comments: ScoreComments;
  phraseScores: PhraseScore[];
  audioUrl?: string; // 远程或本地录音回放 URL
  sampleData?: SampleData[];
  timeOffset?: number; // 自动时间轴对齐偏移量（秒，用于局部录音精准定位）
}

export interface ScoreCalculationResult {
  total: number;
  pitch: number;
  rhythm: number;
  emotion: number;
  comments: ScoreComments;
  phraseScores: PhraseScore[];
  alignedSampleData: SampleData[];
  timeOffset: number;
}

export const RANK_TIERS: { min: number; title: string }[] = [
  { min: 100, title: '天籁传奇' },
  { min: 97, title: '殿堂歌者' },
  { min: 94, title: '金牌唱将' },
  { min: 91, title: '舞台之星' },
  { min: 88, title: '实力唱将' },
  { min: 85, title: '闪耀新星' },
  { min: 82, title: '进阶达人' },
  { min: 79, title: '潜力唱将' },
  { min: 76, title: '稳定发挥' },
  { min: 73, title: '渐入佳境' },
  { min: 70, title: '稳步提升' },
  { min: 65, title: '崭露头角' },
  { min: 60, title: '勤学新星' },
  { min: 55, title: '勇敢开嗓' },
  { min: 0, title: '加油起步' },
];

export const TITLE_COMMENTS: Record<string, string[]> = {
  '天籁传奇': ['满分传奇！无可挑剔的完美演唱，已达专业歌唱家水准！'],
  '殿堂歌者': [
    '殿堂级表现！距离满分传奇仅一步之遥，音色与控制力令人惊艳！',
    '歌者风范！整体完成度接近完美，每一个音符都在掌控之中！',
  ],
  '金牌唱将': [
    '金牌水准！音准、节奏、情感全面在线，是大家学习的榜样！',
    '唱将实力！整场演唱稳定而精彩，细节处理非常到位！',
  ],
  '舞台之星': [
    '舞台表现力出众！声音自信、表达流畅，已具备登台演唱的实力！',
    '星光闪耀！演唱完整而富有感染力，继续保持这份舞台感！',
  ],
  '实力唱将': [
    '实力在线！演唱稳定扎实，距离舞台之星只有细微差距！',
    '唱将潜质！整体表现优秀，再打磨细节就更出彩！',
  ],
  '闪耀新星': [
    '新星闪耀！演唱完整流畅，声音里透着自信的光芒！',
    '表现出色！各维度均衡发展，继续保持稳步上升！',
  ],
  '进阶达人': [
    '进阶有方！演唱完成度很好，技巧正在快速提升！',
    '达人之路！整体表现良好，细节打磨后会更上一层楼！',
  ],
  '潜力唱将': [
    '潜力十足！演唱有不少亮点，继续挖掘声音的可能性！',
    '唱将潜质！基础扎实，加强稳定性会有质的飞跃！',
  ],
  '稳定发挥': [
    '发挥稳定！完整唱完全曲，保持良好的演唱状态！',
    '稳稳当当！整体表现可圈可点，继续向更高目标迈进！',
  ],
  '渐入佳境': [
    '渐入佳境！演唱越来越顺，继续保持这份进步势头！',
    '状态渐好！多数段落表现不错，整体性还可再提升！',
  ],
  '稳步提升': [
    '稳步提升中！已经完成演唱，每个细节的进步都值得肯定！',
    '提升明显！继续练习，音准和节奏会越来越稳！',
  ],
  '崭露头角': [
    '崭露头角！已经展现出不俗的演唱感觉，继续加油！',
    '初露锋芒！基础已经打牢，向更高分数冲刺吧！',
  ],
  '勤学新星': [
    '勤学进步！完整参与演唱就是最大的收获，继续努力！',
    '新星启程！坚持练习音准和节奏，进步会肉眼可见！',
  ],
  '勇敢开嗓': [
    '勇敢开嗓！敢于完整演唱就值得点赞，多听多唱会更棒！',
    '勇气可嘉！跟着范唱多练几遍，下次一定会更好！',
  ],
  '加油起步': [
    '加油起步！别灰心，先跟着范唱慢慢找感觉，你一定行！',
    '迈出第一步最重要！建议分段练习，一小节一小节来！',
  ],
};

export function getRankColor(score: number): string {
  const stops: [number, number, number, number][] = [
    [0, 255, 107, 107],
    [55, 255, 69, 58],
    [62, 255, 159, 10],
    [70, 10, 132, 255],
    [82, 48, 209, 88],
    [94, 255, 214, 10],
    [100, 255, 233, 130],
  ];
  const s = Math.max(0, Math.min(100, score));
  for (let i = 0; i < stops.length - 1; i++) {
    const [s0, r0, g0, b0] = stops[i];
    const [s1, r1, g1, b1] = stops[i + 1];
    if (s >= s0 && s <= s1) {
      const t = (s - s0) / (s1 - s0);
      return `rgb(${Math.round(r0 + (r1 - r0) * t)}, ${Math.round(g0 + (g1 - g0) * t)}, ${Math.round(b0 + (b1 - b0) * t)})`;
    }
  }
  return 'rgb(255, 233, 130)';
}

export function getRankInfo(score: number): RankInfo {
  const idx = RANK_TIERS.findIndex((t) => score >= t.min);
  const tier = idx >= 0 ? RANK_TIERS[idx] : RANK_TIERS[RANK_TIERS.length - 1];
  const next = idx > 0 ? RANK_TIERS[idx - 1] : undefined;
  return {
    lv: score,
    title: tier.title,
    color: getRankColor(score),
    nextTitle: next?.title,
    nextTitleAt: next?.min,
  };
}

export function getRMS(buf: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    sum += buf[i] * buf[i];
  }
  return buf.length > 0 ? Math.sqrt(sum / buf.length) : 0;
}

export function autoCorrelate(buf: Float32Array, sr: number): number | null {
  const rms = getRMS(buf);
  if (rms < CONFIG.voiceVolThreshold) return null;

  let size = buf.length;
  let r1 = 0;
  let r2 = size - 1;
  const thres = 0.2;
  for (let i = 0; i < size / 2; i++) {
    if (Math.abs(buf[i]) < thres) {
      r1 = i;
      break;
    }
  }
  for (let i = 1; i < size / 2; i++) {
    if (Math.abs(buf[size - i]) < thres) {
      r2 = size - i;
      break;
    }
  }

  const sliced = buf.slice(r1, r2);
  size = sliced.length;
  if (size < 2) return null;

  const c = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    let sum = 0;
    for (let j = 0; j < size - i; j++) {
      sum += sliced[j] * sliced[j + i];
    }
    c[i] = sum;
  }

  let d = 0;
  while (d < size - 1 && c[d] > c[d + 1]) d++;

  let maxval = -1;
  let maxpos = -1;
  for (let i = d; i < size; i++) {
    if (c[i] > maxval) {
      maxval = c[i];
      maxpos = i;
    }
  }

  if (maxpos <= 0) return null;
  return sr / maxpos;
}

export function freqToMidi(f: number): number {
  return 69 + 12 * Math.log2(f / 440);
}

export function getMidiY(midi: number, h: number): number {
  return h - ((midi - 45) / (85 - 45)) * h;
}

export function extractMelody(buffer: AudioBuffer): MelodyPoint[] {
  const data = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const step = Math.floor(sr * CONFIG.analyzePrecision);
  const result: MelodyPoint[] = [];

  for (let i = 0; i < data.length; i += step) {
    const slice = data.slice(i, i + 2048);
    const rms = getRMS(slice);
    if (rms > CONFIG.minVol) {
      const freq = autoCorrelate(slice, sr);
      if (freq && freq > 60 && freq < 1100) {
        result.push({
          time: i / sr,
          midi: freqToMidi(freq),
          vol: rms,
        });
      }
    }
  }
  return result;
}

interface UniformFrame {
  time: number;
  volume: number;
}

/**
 * 将基于屏幕刷新率（30Hz / 60Hz / 120Hz / 144Hz）采集的 sampleData
 * 重采样为固定 20Hz（0.05s/帧）均匀时间序列，确保不同屏幕刷新率下
 * 节奏完成度、稳定性、连贯性与气息评分完全一致。
 */
function resampleUniformFrames(samples: SampleData[], bucketSec = CONFIG.analyzePrecision): UniformFrame[] {
  if (samples.length === 0) return [];
  const minTime = samples[0].time;
  const buckets = new Map<number, { sumVol: number; count: number; time: number }>();

  for (const s of samples) {
    const idx = Math.floor((s.time - minTime) / bucketSec);
    const prev = buckets.get(idx);
    if (prev) {
      prev.sumVol += s.volume;
      prev.count += 1;
    } else {
      buckets.set(idx, { sumVol: s.volume, count: 1, time: minTime + idx * bucketSec });
    }
  }

  const keys = Array.from(buckets.keys()).sort((a, b) => a - b);
  return keys.map((k) => {
    const b = buckets.get(k)!;
    return { time: b.time, volume: b.sumVol / b.count };
  });
}

export function calculateBalancedScoreData(
  rawSampleData: SampleData[],
  melodyData: MelodyPoint[]
): ScoreCalculationResult | null {
  // 深拷贝一份采样数据，避免污染原始引用
  const sampleData: SampleData[] = rawSampleData.map((s) => ({ ...s }));

  // ========== 音准评分（50%）==========
  const NOTE_WINDOW = 5 / CONFIG.scrollSpeed; // ±0.05s
  const voicedSamples = sampleData.filter(
    (s): s is SampleData & { midi: number } => s.hasPitch && typeof s.midi === 'number'
  );
  const melTimes = melodyData.map((p) => p.time);

  const findNoteAt = (t: number): MelodyPoint | undefined => {
    if (melTimes.length === 0) return undefined;
    let lo = 0;
    let hi = melTimes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (melTimes[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    let best: MelodyPoint | undefined;
    let bestDist = Infinity;
    for (const idx of [lo, lo - 1]) {
      if (idx >= 0 && idx < melodyData.length) {
        const d = Math.abs(melTimes[idx] - t);
        if (d < bestDist) {
          bestDist = d;
          best = melodyData[idx];
        }
      }
    }
    return bestDist <= NOTE_WINDOW ? best : undefined;
  };

  let alignedFrames = 0;
  let alignedHits = 0;
  let alignedDiffSum = 0;
  let appliedOffset = 0;

  if (voicedSamples.length >= 20 && melodyData.length > 0) {
    // 在 ±4s 内以 0.05s 步长搜索使命中数最大的时间偏移
    let bestOffset = 0;
    let bestHits = -1;
    let bestNoteFrames = -1;
    for (let offset = -4; offset <= 4.0001; offset += 0.05) {
      let hits = 0;
      let noteFrames = 0;
      for (const s of voicedSamples) {
        const note = findNoteAt(s.time - offset);
        if (!note) continue;
        noteFrames++;
        const oct = 12 * Math.round((note.midi - s.midi) / 12);
        const nd = Math.abs(note.midi - (s.midi + oct));
        if (nd < CONFIG.tolerance) hits++;
      }
      if (hits > bestHits || (hits === bestHits && noteFrames > bestNoteFrames)) {
        bestHits = hits;
        bestNoteFrames = noteFrames;
        bestOffset = offset;
      }
    }

    if (Math.abs(bestOffset) > 0.0001) {
      appliedOffset = bestOffset;
      for (const s of sampleData) s.time -= bestOffset;
    }

    for (const s of voicedSamples) {
      const note = findNoteAt(s.time);
      if (!note) {
        s.hasNote = false;
        s.isHit = false;
        s.pitchDiff = 0;
        continue;
      }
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
  const accuracyScore = rawAccuracy * 60;

  const avgDiff = alignedFrames > 0 ? alignedDiffSum / alignedFrames : 0;
  let precisionScore = 0;
  if (avgDiff <= 0.7) precisionScore = 40;
  else if (avgDiff <= 1.0) precisionScore = 36;
  else if (avgDiff <= 1.4) precisionScore = 32;
  else if (avgDiff <= 2.0) precisionScore = 26;
  else if (avgDiff <= 3.0) precisionScore = 20;
  else precisionScore = 12;

  let scorePitch = 30;
  if (alignedFrames >= 10) {
    scorePitch = Math.round(accuracyScore + precisionScore);
    scorePitch = Math.min(100, Math.max(30, scorePitch));
  }

  // ========== 节奏评分（30%）- 刷新率无关的 20Hz 均匀采样 ==========
  const uniformFrames = resampleUniformFrames(sampleData, CONFIG.analyzePrecision);
  const uniformVoicedVol = uniformFrames
    .filter((f) => f.volume > CONFIG.voiceVolThreshold)
    .map((f) => f.volume);

  if (uniformVoicedVol.length === 0) {
    return null;
  }

  // 基于真实时间（秒）的演唱完成度：学生有效发声时长 / 范唱有效发声时长
  const voicedDuration = uniformVoicedVol.length * CONFIG.analyzePrecision;
  const refVoicedDuration = melodyData.length * CONFIG.analyzePrecision;
  const completion = refVoicedDuration > 0 ? Math.min(voicedDuration / refVoicedDuration, 1) : 0;

  const coverage = melodyData.length > 0 ? alignedFrames / melodyData.length : 0;

  let rhythmStability = 0;
  let noteAccuracy = 0;
  let articulation = 0;

  if (uniformVoicedVol.length > 10) {
    let volSmoothness = 0;
    for (let i = 1; i < uniformVoicedVol.length; i++) {
      volSmoothness += Math.abs(uniformVoicedVol[i] - uniformVoicedVol[i - 1]);
    }
    volSmoothness /= uniformVoicedVol.length - 1;

    let attackCount = 0;
    let decayCount = 0;
    let smoothTransitions = 0;

    for (let i = 2; i < uniformVoicedVol.length - 2; i++) {
      const prev = uniformVoicedVol[i - 1];
      const curr = uniformVoicedVol[i];
      const next = uniformVoicedVol[i + 1];

      if (curr > prev * 1.5 && curr > 0.02 && next >= curr * 0.9) {
        attackCount++;
      }
      if (curr < prev * 0.6 && curr < 0.02) {
        decayCount++;
      }
      if (Math.abs(curr - prev) < 0.005 && Math.abs(next - curr) < 0.005) {
        smoothTransitions++;
      }
    }

    if (volSmoothness < 0.003) rhythmStability = 25;
    else if (volSmoothness < 0.005) rhythmStability = 23;
    else if (volSmoothness < 0.008) rhythmStability = 21;
    else if (volSmoothness < 0.012) rhythmStability = 19;
    else if (volSmoothness < 0.018) rhythmStability = 17;
    else if (volSmoothness < 0.025) rhythmStability = 15;
    else rhythmStability = 12;

    if (attackCount > 0 && decayCount > 0) {
      const noteRatio = Math.min(
        attackCount / Math.max(decayCount, 1),
        decayCount / Math.max(attackCount, 1)
      );
      if (noteRatio > 0.8) noteAccuracy = 20;
      else if (noteRatio > 0.6) noteAccuracy = 18;
      else if (noteRatio > 0.4) noteAccuracy = 16;
      else noteAccuracy = 14;
    } else {
      noteAccuracy = 15;
    }

    if (smoothTransitions > uniformVoicedVol.length * 0.3) articulation = 5;
    else if (smoothTransitions > uniformVoicedVol.length * 0.2) articulation = 4;
    else if (smoothTransitions > uniformVoicedVol.length * 0.1) articulation = 3;
    else articulation = 2;
  }

  let completionScore = 0;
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
  else completionScore = 5;

  const scoreRhythm = Math.min(100, completionScore + rhythmStability + noteAccuracy + articulation);

  // ========== 情绪评分（20%）==========
  const volMean = uniformVoicedVol.reduce((a, b) => a + b, 0) / uniformVoicedVol.length;
  const volMin = Math.min(...uniformVoicedVol);
  const volMax = Math.max(...uniformVoicedVol);
  const dynamicRange = volMax - volMin;
  const volStd = Math.sqrt(
    uniformVoicedVol.reduce((a, b) => a + Math.pow(b - volMean, 2), 0) / uniformVoicedVol.length
  );

  // 连贯性：基于完整均匀采样（含静音帧）统计每秒发声停顿次数
  let pauseCount = 0;
  for (let i = 1; i < uniformFrames.length; i++) {
    if (
      uniformFrames[i].volume < CONFIG.voiceVolThreshold &&
      uniformFrames[i - 1].volume >= CONFIG.voiceVolThreshold
    ) {
      pauseCount++;
    }
  }
  const pauseRatio = voicedDuration > 0 ? pauseCount / voicedDuration : 0;

  // 气息控制：在 20Hz 均匀发声帧中，连续发声超过 0.25s（>=5 帧且音量 > 0.02）的占比
  let sustainedFrames = 0;
  let currentSegment = 0;
  for (let i = 0; i < uniformVoicedVol.length; i++) {
    if (uniformVoicedVol[i] > 0.02) {
      currentSegment++;
      if (currentSegment >= 5) {
        sustainedFrames++;
      }
    } else {
      currentSegment = 0;
    }
  }
  const sustainRatio = uniformVoicedVol.length > 0 ? sustainedFrames / uniformVoicedVol.length : 0;

  let volScore = 8;
  if (volMean >= 0.06) volScore = 30;
  else if (volMean >= 0.045) volScore = 27;
  else if (volMean >= 0.035) volScore = 24;
  else if (volMean >= 0.025) volScore = 20;
  else if (volMean >= 0.018) volScore = 16;
  else if (volMean >= 0.012) volScore = 12;

  let dynamicScore = 8;
  if (dynamicRange >= 0.12) dynamicScore = 30;
  else if (dynamicRange >= 0.09) dynamicScore = 27;
  else if (dynamicRange >= 0.07) dynamicScore = 24;
  else if (dynamicRange >= 0.05) dynamicScore = 20;
  else if (dynamicRange >= 0.03) dynamicScore = 16;
  else if (dynamicRange >= 0.02) dynamicScore = 12;

  let smoothnessScore = 7;
  if (pauseRatio < 0.1) smoothnessScore = 25;
  else if (pauseRatio < 0.3) smoothnessScore = 22;
  else if (pauseRatio < 0.5) smoothnessScore = 19;
  else if (pauseRatio < 0.8) smoothnessScore = 15;
  else if (pauseRatio < 1.2) smoothnessScore = 11;

  let breathControl = 7;
  if (sustainRatio > 0.6) breathControl = 15;
  else if (sustainRatio > 0.5) breathControl = 13;
  else if (sustainRatio > 0.4) breathControl = 11;
  else if (sustainRatio > 0.3) breathControl = 9;

  const scoreEmotion = Math.min(100, Math.max(20, volScore + dynamicScore + smoothnessScore + breathControl));

  // ========== 综合评分与温和鼓励保底 ==========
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

  // ========== 乐句识别与乐句级评分（基于真实秒数，修复多除一次步长 Bug）==========
  const phraseScores: PhraseScore[] = [];
  if (sampleData.length > 20) {
    const phrases: { startTime: number; endTime: number; samples: SampleData[] }[] = [];
    let currentPhrase: SampleData[] = [];
    let inPhrase = false;
    let silenceStartTime: number | null = null;

    const SILENCE_THRESHOLD = CONFIG.voiceVolThreshold;
    const MIN_SILENCE_SEC = 0.45; // 持续静音超过 0.45 秒视为乐句结束
    const MIN_PHRASE_SEC = 0.7; // 乐句最短时长 0.7 秒
    const MAX_MERGE_GAP_SEC = 0.6; // 相邻乐句间隔小于 0.6 秒则合并

    const flushPhrase = () => {
      if (currentPhrase.length >= 2) {
        const start = currentPhrase[0].time;
        const end = currentPhrase[currentPhrase.length - 1].time;
        if (end - start >= MIN_PHRASE_SEC) {
          phrases.push({ startTime: start, endTime: end, samples: [...currentPhrase] });
        }
      }
      currentPhrase = [];
    };

    for (let i = 0; i < sampleData.length; i++) {
      const sample = sampleData[i];
      if (sample.volume > SILENCE_THRESHOLD) {
        if (!inPhrase) {
          flushPhrase();
        }
        currentPhrase.push(sample);
        inPhrase = true;
        silenceStartTime = null;
      } else if (inPhrase) {
        if (silenceStartTime === null) {
          silenceStartTime = sample.time;
        }
        if (sample.time - silenceStartTime >= MIN_SILENCE_SEC) {
          flushPhrase();
          inPhrase = false;
          silenceStartTime = null;
        }
      }
    }
    flushPhrase();

    // 合并相邻间隔过短的乐句（真实秒数差）
    const mergedPhrases: typeof phrases = [];
    for (const phrase of phrases) {
      if (mergedPhrases.length === 0) {
        mergedPhrases.push(phrase);
      } else {
        const lastPhrase = mergedPhrases[mergedPhrases.length - 1];
        const gapSec = phrase.startTime - lastPhrase.endTime;
        if (gapSec < MAX_MERGE_GAP_SEC) {
          lastPhrase.endTime = phrase.endTime;
          lastPhrase.samples.push(...phrase.samples);
        } else {
          mergedPhrases.push(phrase);
        }
      }
    }

    for (let i = 0; i < mergedPhrases.length; i++) {
      const phrase = mergedPhrases[i];
      const phraseSamples = phrase.samples;

      // 乐句音准：仅统计旋律上有音符的有效音高帧
      const pitchSamples = phraseSamples.filter((s) => s.hasPitch && s.hasNote !== false);
      const pitchFrames = pitchSamples.length;
      const pitchHits = pitchSamples.filter((s) => s.isHit).length;
      const pitchAvgDiff =
        pitchFrames > 0
          ? pitchSamples.reduce((sum, s) => sum + (s.pitchDiff || 0), 0) / pitchFrames
          : 0;

      let phrasePitchScore = 40;
      if (pitchFrames > 0) {
        const acc = pitchHits / pitchFrames;
        const accScore = acc * 60;
        let precScore = 12;
        if (pitchAvgDiff <= 0.7) precScore = 40;
        else if (pitchAvgDiff <= 1.0) precScore = 36;
        else if (pitchAvgDiff <= 1.4) precScore = 32;
        else if (pitchAvgDiff <= 2.0) precScore = 26;
        else if (pitchAvgDiff <= 3.0) precScore = 20;
        phrasePitchScore = Math.min(100, Math.max(30, Math.round(accScore + precScore)));
      }

      // 乐句节奏与情绪：同样统一重采样至 20Hz
      const pUniform = resampleUniformFrames(phraseSamples, CONFIG.analyzePrecision);
      const pVols = pUniform.map((f) => f.volume);

      let phraseRhythmScore = 40;
      if (pVols.length > 5) {
        let pSmooth = 0;
        for (let j = 1; j < pVols.length; j++) {
          pSmooth += Math.abs(pVols[j] - pVols[j - 1]);
        }
        pSmooth /= pVols.length - 1;

        let stabilityScore = 20;
        if (pSmooth < 0.003) stabilityScore = 50;
        else if (pSmooth < 0.005) stabilityScore = 45;
        else if (pSmooth < 0.008) stabilityScore = 40;
        else if (pSmooth < 0.012) stabilityScore = 34;
        else if (pSmooth < 0.018) stabilityScore = 28;

        const pDyn = Math.max(...pVols) - Math.min(...pVols);
        let pDynScore = 12;
        if (pDyn >= 0.05) pDynScore = 35;
        else if (pDyn >= 0.04) pDynScore = 30;
        else if (pDyn >= 0.03) pDynScore = 25;
        else if (pDyn >= 0.02) pDynScore = 18;

        phraseRhythmScore = Math.min(100, stabilityScore + pDynScore + 15);
      }

      let phraseEmotionScore = 40;
      if (pVols.length > 5) {
        const pVolMean = pVols.reduce((a, b) => a + b, 0) / pVols.length;
        const pDyn = Math.max(...pVols) - Math.min(...pVols);

        let pVolScore = 8;
        if (pVolMean >= 0.06) pVolScore = 35;
        else if (pVolMean >= 0.045) pVolScore = 31;
        else if (pVolMean >= 0.035) pVolScore = 27;
        else if (pVolMean >= 0.025) pVolScore = 22;
        else if (pVolMean >= 0.018) pVolScore = 17;
        else if (pVolMean >= 0.012) pVolScore = 12;

        let pDynScore = 10;
        if (pDyn >= 0.1) pDynScore = 35;
        else if (pDyn >= 0.08) pDynScore = 31;
        else if (pDyn >= 0.06) pDynScore = 27;
        else if (pDyn >= 0.04) pDynScore = 22;
        else if (pDyn >= 0.025) pDynScore = 17;

        let pPause = 0;
        for (let j = 1; j < pUniform.length; j++) {
          if (
            pUniform[j].volume < CONFIG.voiceVolThreshold &&
            pUniform[j - 1].volume >= CONFIG.voiceVolThreshold
          ) {
            pPause++;
          }
        }
        const pDuration = Math.max(pUniform.length * CONFIG.analyzePrecision, 0.1);
        const pPauseRatio = pPause / pDuration;

        let pSmoothScore = 10;
        if (pPauseRatio < 0.1) pSmoothScore = 30;
        else if (pPauseRatio < 0.3) pSmoothScore = 26;
        else if (pPauseRatio < 0.5) pSmoothScore = 22;
        else if (pPauseRatio < 0.8) pSmoothScore = 17;

        phraseEmotionScore = Math.min(100, pVolScore + pDynScore + pSmoothScore);
      }

      const displayStart = Math.max(0, phrase.startTime);
      const displayEnd = Math.max(displayStart, phrase.endTime);

      phraseScores.push({
        id: i + 1,
        startTime: displayStart,
        endTime: displayEnd,
        pitch: phrasePitchScore,
        rhythm: phraseRhythmScore,
        emotion: phraseEmotionScore,
      });
    }
  }

  const comments = generateDetailedComments({
    pitch: scorePitch,
    rhythm: scoreRhythm,
    emotion: scoreEmotion,
    total,
    avgDiff,
    coverage,
    completion,
    rhythmStability,
    noteAccuracy,
    articulation,
    pauseRatio,
    sustainRatio,
    dynamicRange,
    volMean,
    volStd,
  });

  return {
    total,
    pitch: scorePitch,
    rhythm: scoreRhythm,
    emotion: scoreEmotion,
    comments,
    phraseScores,
    alignedSampleData: sampleData,
    timeOffset: appliedOffset,
  };
}

export interface CommentMetrics {
  pitch: number;
  rhythm: number;
  emotion: number;
  total: number;
  avgDiff: number;
  coverage: number;
  completion: number;
  rhythmStability: number;
  noteAccuracy: number;
  articulation: number;
  pauseRatio: number;
  sustainRatio: number;
  dynamicRange: number;
  volMean: number;
  volStd: number;
}

export function generateDetailedComments(m: CommentMetrics): ScoreComments {
  const {
    pitch: p,
    rhythm: r,
    emotion: e,
    total,
    avgDiff,
    completion,
    rhythmStability,
    noteAccuracy,
    articulation,
    pauseRatio,
    sustainRatio,
    dynamicRange,
    volMean,
    volStd,
  } = m;

  const pitchComments = {
    perfect: [
      '音准极其精准！每个音都落在标准位置，专业级听觉表现！',
      '音高控制能力卓越，听感舒适稳定，音准偏差极小！',
      '音准完美！几乎零误差，完全符合专业演唱标准！',
    ],
    amazing: [
      '音准近乎完美！绝大多数音符精准落位，只差毫厘！',
      '音高控制接近专业水准，细听几乎挑不出毛病！',
    ],
    excellent: [
      '音准非常出色！绝大部分音都准确到位，听觉体验极佳！',
      '音高控制优秀，偶有小偏差但不影响整体音乐表现！',
      '音准表现优秀！核心音符非常稳定，令人满意！',
    ],
    great: [
      '音准优秀！核心音准稳定，个别细节音再精确些更好！',
      '音高把握到位！主旋律精准，注意过渡音的落点！',
    ],
    good: [
      '音准表现良好！大部分音符准确，注意细节音准会更出色！',
      '整体音准达标，多做音阶练习有助于提升精确度！',
      '音准基本合格，注意半音和全音的细微差异会更好！',
    ],
    okay: [
      '音准中上！大框架准确，注意高音区的音准控制！',
      '音高方向正确，个别长音容易跑偏，保持气息支撑！',
    ],
    fair: [
      '音准有波动，建议每天练习音阶和琶音，提升听觉敏感度！',
      '部分音高需要调整，多听多唱，培养固定音准感！',
      '音准还在发展中，建议用钢琴辅助练习，找准每个音位！',
    ],
    developing: [
      '音准基本成型，建议跟钢琴哼唱音阶，巩固音高概念！',
      '音高感觉在建立中，先唱准主音，再扩展音域！',
    ],
    weak: [
      '音准还在起步阶段，先慢唱准每个音，再追求连贯！',
      '音高偏差较多，建议一句一句跟唱范唱，逐句校准！',
    ],
    poor: [
      '音准需要加强，建议从基础音阶开始，每天坚持练习！',
      '音高控制还有较大进步空间，跟着范唱慢速练习很重要！',
      '音准需要系统训练，多听专业演唱，培养音准意识！',
    ],
  };

  const pick = (arr: string[]) => arr[Math.floor(Math.random() * arr.length)];
  let cPitch = '';
  if (p >= 95) cPitch = pick(pitchComments.perfect);
  else if (p >= 90) cPitch = pick(pitchComments.amazing);
  else if (p >= 85) cPitch = pick(pitchComments.excellent);
  else if (p >= 80) cPitch = pick(pitchComments.great);
  else if (p >= 75) cPitch = pick(pitchComments.good);
  else if (p >= 70) cPitch = pick(pitchComments.okay);
  else if (p >= 65) cPitch = pick(pitchComments.fair);
  else if (p >= 60) cPitch = pick(pitchComments.developing);
  else if (p >= 55) cPitch = pick(pitchComments.weak);
  else cPitch = pick(pitchComments.poor);

  if (avgDiff > 3) cPitch += ' 平均偏差超过3个半音，需要重点练习音程听辨！';
  else if (avgDiff > 2.5) cPitch += ' 音准偏差明显，建议用慢速演唱练习！';
  else if (avgDiff > 1.8) cPitch += ' 音准有提升空间，注意音准预判和气息稳定！';
  else if (avgDiff < 0.8) cPitch += ' 平均偏差极小，音准控制达到专业水准！';

  let rhythmMainComment = '';
  let rhythmTechnicalComment = '';
  if (r >= 95) rhythmMainComment = '节奏掌控卓越！专业级别的节奏控制，完美驾驭音乐！';
  else if (r >= 90) rhythmMainComment = '节奏感极佳！绝大部分节拍精准，乐感十足！';
  else if (r >= 85) rhythmMainComment = '节奏非常出色！整体节奏流畅，控制力很强！';
  else if (r >= 80) rhythmMainComment = '节奏表现优秀！基本跟上音乐骨架，偶有细微波动！';
  else if (r >= 75) rhythmMainComment = '节奏良好！大部分时间卡点准确，继续保持！';
  else if (r >= 70) rhythmMainComment = '节奏基本准确！注意保持稳定的速度感！';
  else if (r >= 65) rhythmMainComment = '节奏尚可，需要加强稳定性训练！';
  else if (r >= 60) rhythmMainComment = '节奏需要提升，建议用节拍器辅助练习！';
  else if (r >= 50) rhythmMainComment = '节奏感较弱，建议从基础节奏型开始练习！';
  else rhythmMainComment = '节奏需要重点突破，多听多练是关键！';

  if (completion < 0.5) rhythmTechnicalComment += ' 演唱完整度偏低，建议完整唱完每首歌！';
  else if (completion < 0.7) rhythmTechnicalComment += ' 完整度有待提高，跟上音乐的完整进程！';

  if (rhythmStability < 15) rhythmTechnicalComment += ' 节拍稳定性不足，节奏时快时慢，建议用节拍器练习！';
  else if (rhythmStability < 20) rhythmTechnicalComment += ' 节拍波动较大，注意保持恒定的速度！';

  if (noteAccuracy < 16) rhythmTechnicalComment += ' 音符时值控制不准，建议练习音符长短！';
  else if (noteAccuracy < 18) rhythmTechnicalComment += ' 时值准确性有提升空间，注意音符的完整性！';

  if (articulation < 4) rhythmTechnicalComment += ' 起音收音不够清晰，建议练习吐字发音的连贯性！';

  if (!rhythmTechnicalComment) {
    if (rhythmStability >= 23 && noteAccuracy >= 18 && articulation >= 4) {
      rhythmTechnicalComment += ' 起音收音清晰，时值准确，节拍稳定，节奏基本功扎实！';
    } else {
      rhythmTechnicalComment += ' 节奏表现全面，继续加强细节控制！';
    }
  }
  const cRhythm = rhythmMainComment + rhythmTechnicalComment;

  let emotionMainComment = '';
  let emotionTechnicalComment = '';
  if (e >= 95) emotionMainComment = '情感表达卓越！专业级的情绪掌控，感染力极强！';
  else if (e >= 90) emotionMainComment = '情感表达出色！声音富有层次，能打动听众！';
  else if (e >= 85) emotionMainComment = '情感丰富！声音有起伏，演唱很有感染力！';
  else if (e >= 80) emotionMainComment = '情绪表达良好！强弱对比明显，听感舒适！';
  else if (e >= 75) emotionMainComment = '情绪尚可，声音有一定的变化和层次！';
  else if (e >= 70) emotionMainComment = '情绪表现一般，建议更自然地流露情感！';
  else if (e >= 65) emotionMainComment = '情感表达有待提高，尝试更投入地演唱！';
  else if (e >= 60) emotionMainComment = '声音较为平淡，建议感受歌曲的情感变化！';
  else if (e >= 50) emotionMainComment = '声音缺乏变化，多听原唱学习情感表达！';
  else emotionMainComment = '声音需要大幅提升，加强情感投入和技巧训练！';

  if (volMean < 0.02) emotionTechnicalComment += ' 整体音量偏小，建议大胆发声，提升音量！';
  else if (volMean < 0.03) emotionTechnicalComment += ' 音量适中，可以再放开一些！';

  if (dynamicRange < 0.03) emotionTechnicalComment += ' 动态范围偏小，声音缺乏起伏，建议练习强弱对比！';
  else if (dynamicRange < 0.04) emotionTechnicalComment += ' 强弱对比还可以，可以更鲜明一些！';

  if (pauseRatio > 1.2) emotionTechnicalComment += ' 声音断续明显，连贯性不足，建议练习气息支持！';
  else if (pauseRatio > 0.8) emotionTechnicalComment += ' 停顿较多，注意乐句的连贯演唱！';
  else if (pauseRatio < 0.1) emotionTechnicalComment += ' 声音非常连贯，流畅度极佳！';

  if (sustainRatio < 0.4) emotionTechnicalComment += ' 气息控制较弱，长音支撑不足，建议练习腹式呼吸！';
  else if (sustainRatio < 0.5) emotionTechnicalComment += ' 气息支持有待提高，加强气息训练！';
  else if (sustainRatio > 0.6) emotionTechnicalComment += ' 气息控制优秀，长音支撑能力强！';

  if (volStd > 0.08) emotionTechnicalComment += ' 声音稳定性不足，波动较大，注意气息平稳！';
  else if (volStd > 0.06) emotionTechnicalComment += ' 声音稳定性可以提升，控制好音量变化！';

  if (!emotionTechnicalComment) {
    if (dynamicRange >= 0.05 && pauseRatio < 0.3 && sustainRatio > 0.5) {
      emotionTechnicalComment += ' 气息控制优秀，连贯性强，动态范围丰富，情感表达完整！';
    } else {
      emotionTechnicalComment += ' 情绪表达全面，继续完善细节！';
    }
  }
  const cEmotion = emotionMainComment + emotionTechnicalComment;

  const rankInfo = getRankInfo(total);
  const titlePool = TITLE_COMMENTS[rankInfo.title] || [];
  let cOverall = titlePool.length > 0 ? pick(titlePool) : '';
  cOverall += ` 本次总分 ${total} 分（音准 ${p} · 节奏 ${r} · 情绪 ${e}），当前等级 Lv.${total}「${rankInfo.title}」。`;
  if (rankInfo.nextTitle && rankInfo.nextTitleAt !== undefined) {
    cOverall += ` 再得 ${rankInfo.nextTitleAt - total} 分即可晋升「${rankInfo.nextTitle}」（Lv.${rankInfo.nextTitleAt}），继续加油！`;
  } else {
    cOverall += ' 已登顶最高荣誉，你就是全场的焦点！';
  }

  return { overall: cOverall, pitch: cPitch, rhythm: cRhythm, emotion: cEmotion };
}

/**
 * 将 AudioBuffer 降采样转换为单声道 16-bit WAV（默认 22.05kHz）
 */
export function audioBufferToWav(buffer: AudioBuffer, targetSampleRate = 22050): Blob {
  const originalRate = buffer.sampleRate;
  const ratio = originalRate / targetSampleRate;
  const newLength = Math.floor(buffer.length / ratio);
  const numOfChan = 1;
  const length = newLength * numOfChan * 2 + 44;
  const bufferArray = new ArrayBuffer(length);
  const view = new DataView(bufferArray);
  let pos = 0;

  const setU16 = (val: number) => {
    view.setUint16(pos, val, true);
    pos += 2;
  };
  const setU32 = (val: number) => {
    view.setUint32(pos, val, true);
    pos += 4;
  };

  setU32(0x46464952); // "RIFF"
  setU32(length - 8);
  setU32(0x45564157); // "WAVE"
  setU32(0x20746d66); // "fmt "
  setU32(16);
  setU16(1); // PCM
  setU16(numOfChan);
  setU32(targetSampleRate);
  setU32(targetSampleRate * 2 * numOfChan);
  setU16(numOfChan * 2);
  setU16(16);
  setU32(0x61746164); // "data"
  setU32(length - pos - 4);

  const sourceChannel = buffer.getChannelData(0);
  let offset = 0;
  while (pos < length) {
    const srcIndex = Math.floor(offset * ratio);
    if (srcIndex < sourceChannel.length) {
      let sample = Math.max(-1, Math.min(1, sourceChannel[srcIndex]));
      sample = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      view.setInt16(pos, sample, true);
    }
    pos += 2;
    offset++;
  }

  return new Blob([bufferArray], { type: 'audio/wav' });
}

/**
 * 从上传的文件名中提取干净的歌曲名（如 "小星星-干声.mp3" -> "小星星"）
 */
export function extractSongTitleFromFileName(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  const cleaned = withoutExt
    .replace(/[-_\s]*(干声|人声|范唱|vocal|vocals|accompaniment|伴奏)$/i, '')
    .trim();
  return cleaned || withoutExt || '课堂曲目';
}

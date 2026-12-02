// ================= 演唱画像诊断与可视化数据预处理 =================
import type { MelodyPoint, SampleData } from '@/lib/audio-analysis';

export type PitchPointStatus = 'hit' | 'high' | 'low' | 'free';

export interface ProcessedStudentPoint {
  time: number;
  rawMidi: number;
  displayMidi: number; // 八度折算 + 去毛刺后的展示 MIDI
  refMidi?: number; // 对应时刻的标准旋律 MIDI
  signedDiff?: number; // displayMidi - refMidi（正=偏高，负=偏低）
  status: PitchPointStatus;
}

export interface MissedRegion {
  startTime: number;
  endTime: number;
  avgMidi: number;
}

export interface DiagnosticIssue {
  id: string;
  kind: 'high' | 'low' | 'missed';
  startTime: number;
  endTime: number;
  avgDiff: number; // 半音数（漏唱为 0）
  label: string;
  severity: number;
}

export interface PortraitAnalysis {
  points: ProcessedStudentPoint[];
  missedRegions: MissedRegion[];
  issues: DiagnosticIssue[];
  minTime: number;
  maxTime: number;
  minMidi: number;
  maxMidi: number;
  hitCount: number;
  highCount: number;
  lowCount: number;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SOLFEGE_NAMES = ['1 do', '#1', '2 re', '#2', '3 mi', '4 fa', '#4', '5 sol', '#5', '6 la', '#6', '7 si'];

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const octave = Math.floor(rounded / 12) - 1;
  const note = NOTE_NAMES[((rounded % 12) + 12) % 12];
  return `${note}${octave}`;
}

export function midiToSolfege(midi: number): string {
  const rounded = Math.round(midi);
  return SOLFEGE_NAMES[((rounded % 12) + 12) % 12];
}

export function formatMidiLabel(midi: number, mode: 'solfege' | 'note'): string {
  const rounded = Math.round(midi);
  if (mode === 'note') return midiToNoteName(rounded);
  const sol = midiToSolfege(rounded);
  // 遇到 C（do）时附带八度提示，避免跨八度混淆
  if (((rounded % 12) + 12) % 12 === 0) {
    const oct = Math.floor(rounded / 12) - 1;
    return `${sol} (C${oct})`;
  }
  return sol;
}

export function isNaturalNote(midi: number): boolean {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  return pc === 0 || pc === 2 || pc === 4 || pc === 5 || pc === 7 || pc === 9 || pc === 11;
}

function findNearestMelody(
  melodyData: MelodyPoint[],
  t: number,
  maxWindowSec: number
): MelodyPoint | undefined {
  if (melodyData.length === 0) return undefined;
  let lo = 0;
  let hi = melodyData.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (melodyData[mid].time < t) lo = mid + 1;
    else hi = mid;
  }
  let best: MelodyPoint | undefined;
  let bestDist = Infinity;
  for (const idx of [lo, lo - 1]) {
    if (idx >= 0 && idx < melodyData.length) {
      const d = Math.abs(melodyData[idx].time - t);
      if (d < bestDist) {
        bestDist = d;
        best = melodyData[idx];
      }
    }
  }
  return bestDist <= maxWindowSec ? best : undefined;
}

function median3(a: number, b: number, c: number): number {
  if ((a <= b && b <= c) || (c <= b && b <= a)) return b;
  if ((b <= a && a <= c) || (c <= a && a <= b)) return a;
  return c;
}

export function analyzePortraitData(
  sampleData: SampleData[],
  melodyData: MelodyPoint[],
  tolerance: number
): PortraitAnalysis {
  // 1. 计算标准旋律中位音高（供无标准音处的八度参考）
  const sortedMelMidis = melodyData.map((m) => m.midi).sort((a, b) => a - b);
  const medianMelMidi =
    sortedMelMidis.length > 0 ? sortedMelMidis[Math.floor(sortedMelMidis.length / 2)] : 60;

  // 2. 提取有音高的学生点并做八度折算（与评分口径完全一致）
  const rawPoints: ProcessedStudentPoint[] = [];
  for (const s of sampleData) {
    if (!s.hasPitch || typeof s.midi !== 'number' || !Number.isFinite(s.midi)) continue;
    const note = findNearestMelody(melodyData, s.time, 0.12);
    const anchorMidi = note ? note.midi : medianMelMidi;
    const octOffset = 12 * Math.round((anchorMidi - s.midi) / 12);
    const alignedMidi = s.midi + octOffset;

    if (note) {
      const signedDiff = alignedMidi - note.midi;
      const absDiff = Math.abs(signedDiff);
      const status: PitchPointStatus =
        absDiff < tolerance ? 'hit' : signedDiff > 0 ? 'high' : 'low';
      rawPoints.push({
        time: s.time,
        rawMidi: s.midi,
        displayMidi: alignedMidi,
        refMidi: note.midi,
        signedDiff,
        status,
      });
    } else {
      rawPoints.push({
        time: s.time,
        rawMidi: s.midi,
        displayMidi: alignedMidi,
        status: 'free',
      });
    }
  }

  // 3. 去尖刺毛刺（3点中值滤波抑制孤立 1 帧八度/噪声跳变）
  const points: ProcessedStudentPoint[] = rawPoints.map((pt, i) => {
    if (i === 0 || i === rawPoints.length - 1) return pt;
    const prev = rawPoints[i - 1];
    const next = rawPoints[i + 1];
    if (pt.time - prev.time < 0.16 && next.time - pt.time < 0.16) {
      const prevGap = Math.abs(pt.displayMidi - prev.displayMidi);
      const nextGap = Math.abs(pt.displayMidi - next.displayMidi);
      const neighborGap = Math.abs(prev.displayMidi - next.displayMidi);
      if (prevGap > 3 && nextGap > 3 && neighborGap < 2.5) {
        const smoothed = median3(prev.displayMidi, pt.displayMidi, next.displayMidi);
        if (typeof pt.refMidi === 'number') {
          const signedDiff = smoothed - pt.refMidi;
          const status: PitchPointStatus =
            Math.abs(signedDiff) < tolerance ? 'hit' : signedDiff > 0 ? 'high' : 'low';
          return { ...pt, displayMidi: smoothed, signedDiff, status };
        }
        return { ...pt, displayMidi: smoothed };
      }
    }
    return pt;
  });

  // 4. 检测漏唱区域（标准旋律持续发声 >= 0.55s 但学生无发声）
  const voicedTimes = sampleData
    .filter((s) => s.volume > 0.01)
    .map((s) => s.time)
    .sort((a, b) => a - b);

  const hasStudentVoiceNear = (t: number, win = 0.28): boolean => {
    if (voicedTimes.length === 0) return false;
    let lo = 0;
    let hi = voicedTimes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (voicedTimes[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    for (const idx of [lo, lo - 1]) {
      if (idx >= 0 && idx < voicedTimes.length && Math.abs(voicedTimes[idx] - t) <= win) {
        return true;
      }
    }
    return false;
  };

  const missedRegions: MissedRegion[] = [];
  if (melodyData.length > 0 && sampleData.length > 0) {
    let segStart: number | null = null;
    let segEnd = 0;
    let midiSum = 0;
    let midiCount = 0;

    const flushMissed = () => {
      if (segStart !== null && segEnd - segStart >= 0.55 && midiCount >= 6) {
        missedRegions.push({
          startTime: Math.max(0, segStart),
          endTime: Math.max(0, segEnd),
          avgMidi: midiSum / midiCount,
        });
      }
      segStart = null;
      midiSum = 0;
      midiCount = 0;
    };

    for (let i = 0; i < melodyData.length; i++) {
      const m = melodyData[i];
      const prevM = i > 0 ? melodyData[i - 1] : null;
      if (prevM && m.time - prevM.time > 0.3) {
        flushMissed();
      }
      if (!hasStudentVoiceNear(m.time)) {
        if (segStart === null) segStart = m.time;
        segEnd = m.time;
        midiSum += m.midi;
        midiCount++;
      } else {
        flushMissed();
      }
    }
    flushMissed();
  }

  // 5. 提取重点错音区（偏高 / 偏低 / 漏唱），按严重程度选 Top 4 并按时间排序
  const rawIssues: DiagnosticIssue[] = [];
  let curKind: 'high' | 'low' | null = null;
  let curStart = 0;
  let curEnd = 0;
  let diffSum = 0;
  let diffCount = 0;

  const flushPitchIssue = () => {
    if (curKind && curEnd - curStart >= 0.35 && diffCount >= 4) {
      const avgDiff = diffSum / diffCount;
      const st = Math.max(0, curStart);
      const en = Math.max(st, curEnd);
      const duration = en - st;
      rawIssues.push({
        id: `${curKind}_${st.toFixed(1)}_${en.toFixed(1)}`,
        kind: curKind,
        startTime: st,
        endTime: en,
        avgDiff,
        label:
          curKind === 'high'
            ? `📈 ${st.toFixed(1)}-${en.toFixed(1)}s 偏高 ${avgDiff.toFixed(1)}半音`
            : `📉 ${st.toFixed(1)}-${en.toFixed(1)}s 偏低 ${avgDiff.toFixed(1)}半音`,
        severity: duration * avgDiff,
      });
    }
    curKind = null;
    diffSum = 0;
    diffCount = 0;
  };

  for (const pt of points) {
    if (pt.status === 'high' || pt.status === 'low') {
      if (curKind === pt.status && pt.time - curEnd <= 0.32) {
        curEnd = pt.time;
        diffSum += Math.abs(pt.signedDiff || 0);
        diffCount++;
      } else {
        flushPitchIssue();
        curKind = pt.status;
        curStart = pt.time;
        curEnd = pt.time;
        diffSum = Math.abs(pt.signedDiff || 0);
        diffCount = 1;
      }
    } else if (curKind && pt.time - curEnd > 0.32) {
      flushPitchIssue();
    }
  }
  flushPitchIssue();

  for (const m of missedRegions) {
    const dur = m.endTime - m.startTime;
    rawIssues.push({
      id: `missed_${m.startTime.toFixed(1)}_${m.endTime.toFixed(1)}`,
      kind: 'missed',
      startTime: m.startTime,
      endTime: m.endTime,
      avgDiff: 0,
      label: `🔇 ${m.startTime.toFixed(1)}-${m.endTime.toFixed(1)}s 漏唱`,
      severity: dur * 2.2,
    });
  }

  const issues = rawIssues
    .sort((a, b) => b.severity - a.severity)
    .slice(0, 4)
    .sort((a, b) => a.startTime - b.startTime);

  // 6. 时间与纵轴范围：以标准旋律主音域为核心（±4 半音），防止离群点压扁旋律线
  const allTimes = [
    ...melodyData.map((m) => m.time),
    ...sampleData.map((s) => s.time),
  ];
  const minTime = allTimes.length > 0 ? Math.max(0, Math.min(...allTimes)) : 0;
  const maxTime = allTimes.length > 0 ? Math.max(minTime + 1, ...allTimes) : 10;

  let minMidi: number;
  let maxMidi: number;
  if (sortedMelMidis.length > 0) {
    // 取 2% ~ 98% 分位防止干声自身偶发杂音点拉爆范围
    const melLow = sortedMelMidis[Math.floor(sortedMelMidis.length * 0.02)];
    const melHigh = sortedMelMidis[Math.min(sortedMelMidis.length - 1, Math.ceil(sortedMelMidis.length * 0.98))];
    minMidi = Math.floor(melLow - 4);
    maxMidi = Math.ceil(melHigh + 4);
  } else if (points.length > 0) {
    const stuMidis = points.map((p) => p.displayMidi).sort((a, b) => a - b);
    minMidi = Math.floor(stuMidis[0] - 2);
    maxMidi = Math.ceil(stuMidis[stuMidis.length - 1] + 2);
  } else {
    minMidi = 55;
    maxMidi = 75;
  }

  let hitCount = 0;
  let highCount = 0;
  let lowCount = 0;
  for (const pt of points) {
    if (pt.status === 'hit') hitCount++;
    else if (pt.status === 'high') highCount++;
    else if (pt.status === 'low') lowCount++;
  }

  return {
    points,
    missedRegions,
    issues,
    minTime,
    maxTime,
    minMidi,
    maxMidi,
    hitCount,
    highCount,
    lowCount,
  };
}

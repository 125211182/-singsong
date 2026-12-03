// ================= Web Audio 多轨同步混音引擎 & 二声部叠录合成工具 =================
import { audioBufferToWav } from '@/lib/audio-analysis';

export interface MixerTrackSpec {
  id: string;
  buffer: AudioBuffer;
  gain: number; // 0 ~ 1
}

/**
 * 同步播放多条 AudioBuffer（如 伴奏 + 原唱/一声部/二声部 + 叠录学生声部），
 * 支持实时平滑调音量、从任意时间点 seek 试听，以及统一安全停止。
 */
export class MultiTrackPlayer {
  private ctx: AudioContext | null = null;
  private sources = new Map<string, AudioBufferSourceNode>();
  private gains = new Map<string, GainNode>();
  private startedAtCtxTime = 0;
  private startOffsetSec = 0;
  private maxDuration = 0;
  private running = false;

  start(
    ctx: AudioContext,
    tracks: MixerTrackSpec[],
    offsetSec = 0,
    onEnded?: () => void
  ): { startTime: number; duration: number } {
    this.stop();
    this.ctx = ctx;

    const validTracks = tracks.filter((t) => t.buffer && t.buffer.duration > 0);
    if (validTracks.length === 0) {
      return { startTime: ctx.currentTime, duration: 0 };
    }

    this.maxDuration = validTracks.reduce((m, t) => Math.max(m, t.buffer.duration), 0);
    const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, this.maxDuration - 0.05)));
    this.startOffsetSec = safeOffset;
    // 略微延后 20ms 调度，保证所有轨道采样级精准对齐
    const scheduleAt = ctx.currentTime + 0.02;
    this.startedAtCtxTime = scheduleAt;
    this.running = true;

    let longestId = validTracks[0].id;
    let longestDur = validTracks[0].buffer.duration;
    for (const t of validTracks) {
      if (t.buffer.duration > longestDur) {
        longestDur = t.buffer.duration;
        longestId = t.id;
      }
    }

    for (const track of validTracks) {
      if (safeOffset >= track.buffer.duration) continue;
      const src = ctx.createBufferSource();
      src.buffer = track.buffer;
      const gainNode = ctx.createGain();
      gainNode.gain.setValueAtTime(clampGain(track.gain), scheduleAt);
      src.connect(gainNode);
      gainNode.connect(ctx.destination);

      if (track.id === longestId) {
        src.onended = () => {
          if (this.running) {
            this.running = false;
            this.sources.clear();
            this.gains.clear();
            onEnded?.();
          }
        };
      }

      src.start(scheduleAt, safeOffset);
      this.sources.set(track.id, src);
      this.gains.set(track.id, gainNode);
    }

    return { startTime: scheduleAt - safeOffset, duration: this.maxDuration };
  }

  setTrackGain(trackId: string, gain: number): void {
    const node = this.gains.get(trackId);
    if (!node || !this.ctx) return;
    const clamped = clampGain(gain);
    try {
      node.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.02);
    } catch {
      node.gain.value = clamped;
    }
  }

  getCurrentTime(): number {
    if (!this.running || !this.ctx) return this.startOffsetSec;
    const elapsed = Math.max(0, this.ctx.currentTime - this.startedAtCtxTime);
    return Math.min(this.maxDuration, this.startOffsetSec + elapsed);
  }

  isRunning(): boolean {
    return this.running;
  }

  stop(): void {
    this.running = false;
    this.sources.forEach((src) => {
      try {
        src.onended = null;
        src.stop();
      } catch {
        // ignore already stopped
      }
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    });
    this.gains.forEach((g) => {
      try {
        g.disconnect();
      } catch {
        // ignore
      }
    });
    this.sources.clear();
    this.gains.clear();
  }
}

function clampGain(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1.5, v));
}

export async function blobToAudioBuffer(
  ctx: AudioContext,
  blob: Blob
): Promise<AudioBuffer> {
  const ab = await blob.arrayBuffer();
  return ctx.decodeAudioData(ab.slice(0));
}

/**
 * 将多条 AudioBuffer（例如：伴奏 + 一声部学生录音 + 二声部学生录音）混音为单个可回放的 WAV Blob，
 * 用于“声部叠录合唱”合成双声部合唱作品。
 */
export function mixAudioBuffersToWav(
  tracks: { buffer: AudioBuffer; gain: number; offsetSec?: number }[],
  sampleRate = 22050
): Blob {
  const valid = tracks.filter((t) => t.buffer && t.buffer.length > 0 && t.gain > 0);
  if (valid.length === 0) {
    throw new Error('缺少可混音的音频轨道');
  }

  let totalSec = 0;
  for (const t of valid) {
    const end = Math.max(0, t.offsetSec || 0) + t.buffer.duration;
    if (end > totalSec) totalSec = end;
  }

  const outLength = Math.max(1, Math.ceil(totalSec * sampleRate));
  const mixed = new Float32Array(outLength);

  for (const t of valid) {
    const src = t.buffer;
    const srcRate = src.sampleRate;
    const ch0 = src.getChannelData(0);
    const ch1 = src.numberOfChannels > 1 ? src.getChannelData(1) : null;
    const startSample = Math.max(0, Math.floor((t.offsetSec || 0) * sampleRate));
    const trackOutLen = Math.floor(src.duration * sampleRate);

    for (let i = 0; i < trackOutLen; i++) {
      const dstIdx = startSample + i;
      if (dstIdx >= outLength) break;
      const srcPos = (i * srcRate) / sampleRate;
      const idx = Math.floor(srcPos);
      if (idx >= ch0.length) break;
      const sample = ch1 ? (ch0[idx] + ch1[idx]) * 0.5 : ch0[idx];
      mixed[dstIdx] += sample * t.gain;
    }
  }

  // 柔和防削波归一化
  let peak = 0;
  for (let i = 0; i < mixed.length; i++) {
    const a = Math.abs(mixed[i]);
    if (a > peak) peak = a;
  }
  if (peak > 0.96) {
    const scale = 0.96 / peak;
    for (let i = 0; i < mixed.length; i++) {
      mixed[i] *= scale;
    }
  }

  // 包装成伪 AudioBuffer 接口复用 audioBufferToWav
  const offlineLike = {
    sampleRate,
    length: mixed.length,
    duration: mixed.length / sampleRate,
    numberOfChannels: 1,
    getChannelData: () => mixed,
  } as unknown as AudioBuffer;

  return audioBufferToWav(offlineLike, sampleRate);
}

export function formatTimeMMSS(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

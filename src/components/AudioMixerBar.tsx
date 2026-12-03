'use client';

import { formatTimeMMSS } from '@/lib/audio-mixer';

export interface MixerVolumes {
  acc: number; // 伴奏音量 0..1
  guide: number; // 单声部原声/导唱音量 0..1
  part1: number; // 二声部模式：一声部原声音量 0..1
  part2: number; // 二声部模式：二声部原声音量 0..1
}

interface AudioMixerBarProps {
  isTwoPart: boolean;
  activePartId: string; // 'main' | 'part1' | 'part2'
  hasRef: boolean;
  hasAcc: boolean;
  hasDemo: boolean;
  hasPart1: boolean;
  hasPart2: boolean;
  isRecording: boolean;
  isAuditioning: boolean;
  auditionTime: number;
  duration: number;
  volumes: MixerVolumes;
  onChangeVolume: (key: keyof MixerVolumes, val: number) => void;
  onToggleAudition: () => void;
  onSeekAudition: (timeSec: number) => void;
  onApplyPreset?: (preset: 'full' | 'part1' | 'part2' | 'acc') => void;
  compact?: boolean;
}

export default function AudioMixerBar({
  isTwoPart,
  activePartId,
  hasRef,
  hasAcc,
  hasDemo,
  hasPart1,
  hasPart2,
  isRecording,
  isAuditioning,
  auditionTime,
  duration,
  volumes,
  onChangeVolume,
  onToggleAudition,
  onSeekAudition,
  onApplyPreset,
  compact = false,
}: AudioMixerBarProps) {
  const canAudition = hasRef || hasAcc || hasDemo || hasPart1 || hasPart2;
  const bleedRisk =
    isRecording &&
    ((!isTwoPart && volumes.guide > 0.05) ||
      (isTwoPart && activePartId === 'part1' && volumes.part1 > 0.05) ||
      (isTwoPart && activePartId === 'part2' && volumes.part2 > 0.05));

  return (
    <div
      className={`rounded-xl border border-[#2f2f36] bg-[#16161a] ${
        compact ? 'p-2.5 mb-3' : 'p-3 mb-4'
      }`}
    >
      {/* 顶行：试听开关 + 进度条 + 二声部快捷预设 */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!canAudition || isRecording}
          onClick={onToggleAudition}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            isAuditioning
              ? 'bg-[#ffd60a] text-black'
              : 'bg-[#0a84ff]/20 text-[#58a6ff] border border-[#0a84ff]/40 hover:bg-[#0a84ff]/30'
          }`}
        >
          <span>{isAuditioning ? '⏸ 暂停试听' : '🎧 试听原声/伴奏'}</span>
        </button>

        {/* 进度条 */}
        <div className="flex min-w-[140px] flex-1 items-center gap-2">
          <span className="w-9 text-right font-mono text-[11px] text-[#888]">
            {formatTimeMMSS(auditionTime)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(1, duration)}
            step={0.1}
            disabled={!canAudition || isRecording}
            value={Math.min(auditionTime, Math.max(1, duration))}
            onChange={(e) => onSeekAudition(Number(e.target.value))}
            className="h-1.5 flex-1 accent-[#0a84ff] cursor-pointer disabled:opacity-40"
          />
          <span className="w-9 font-mono text-[11px] text-[#666]">
            {formatTimeMMSS(duration)}
          </span>
        </div>

        {/* 二声部一键试听预设 */}
        {isTwoPart && onApplyPreset && (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => onApplyPreset('full')}
              className="rounded-md border border-[#3a3a42] bg-[#222228] px-2 py-1 text-[10px] font-semibold text-[#ddd] hover:border-[#bf5af2] hover:text-white cursor-pointer"
            >
              听合唱
            </button>
            <button
              type="button"
              onClick={() => onApplyPreset('part1')}
              className="rounded-md border border-[#3a3a42] bg-[#222228] px-2 py-1 text-[10px] font-semibold text-[#58a6ff] hover:border-[#0a84ff] cursor-pointer"
            >
              试听一声部
            </button>
            <button
              type="button"
              onClick={() => onApplyPreset('part2')}
              className="rounded-md border border-[#3a3a42] bg-[#222228] px-2 py-1 text-[10px] font-semibold text-[#d392ff] hover:border-[#bf5af2] cursor-pointer"
            >
              试听二声部
            </button>
            <button
              type="button"
              onClick={() => onApplyPreset('acc')}
              className="rounded-md border border-[#3a3a42] bg-[#222228] px-2 py-1 text-[10px] font-semibold text-[#30d158] hover:border-[#30d158] cursor-pointer"
            >
              纯伴奏
            </button>
          </div>
        )}
      </div>

      {/* 音量滑块区 */}
      <div
        className={`mt-2.5 grid gap-2.5 ${
          isTwoPart ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
        }`}
      >
        {/* 伴奏音量 */}
        <VolumeSlider
          label="🎼 伴奏音量"
          value={volumes.acc}
          disabled={!hasAcc}
          accent="#30d158"
          hint={!hasAcc ? '未加载' : undefined}
          onChange={(v) => onChangeVolume('acc', v)}
        />

        {!isTwoPart ? (
          <VolumeSlider
            label={hasDemo ? '🗣️ 原唱/导唱' : '🗣️ 干声导唱'}
            value={volumes.guide}
            disabled={!hasRef && !hasDemo}
            accent="#0a84ff"
            hint={isRecording && volumes.guide === 0 ? '评测静音' : undefined}
            onChange={(v) => onChangeVolume('guide', v)}
          />
        ) : (
          <>
            <VolumeSlider
              label="🎵 一声部原声"
              value={volumes.part1}
              disabled={!hasPart1}
              accent="#0a84ff"
              hint={
                isRecording && activePartId === 'part2' && volumes.part1 > 0
                  ? '陪唱抗干扰'
                  : undefined
              }
              onChange={(v) => onChangeVolume('part1', v)}
            />
            <VolumeSlider
              label="🎵 二声部原声"
              value={volumes.part2}
              disabled={!hasPart2}
              accent="#bf5af2"
              hint={
                isRecording && activePartId === 'part1' && volumes.part2 > 0
                  ? '陪唱抗干扰'
                  : undefined
              }
              onChange={(v) => onChangeVolume('part2', v)}
            />
          </>
        )}
      </div>

      {bleedRisk && (
        <div className="mt-2 rounded-md border border-[#ffd60a]/35 bg-[#ffd60a]/10 px-2.5 py-1 text-[11px] text-[#ffd60a]">
          ⚠️ 正在评测中：外放当前声部导唱可能被麦克风录入干扰音准判分，正式评测建议将导唱拉至 0% 或佩戴耳机。
        </div>
      )}
    </div>
  );
}

function VolumeSlider({
  label,
  value,
  disabled,
  accent,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  disabled?: boolean;
  accent: string;
  hint?: string;
  onChange: (v: number) => void;
}) {
  const pct = Math.round(value * 100);
  return (
    <div
      className={`flex items-center gap-2 rounded-lg border border-[#292930] bg-[#1d1d22] px-2.5 py-1.5 ${
        disabled ? 'opacity-45' : ''
      }`}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange(pct > 0 ? 0 : 0.8)}
        title={pct > 0 ? '点击静音' : '点击恢复音量'}
        className="shrink-0 text-[11px] font-semibold text-[#ddd] hover:text-white cursor-pointer disabled:cursor-not-allowed"
      >
        {pct === 0 ? '🔇' : '🔊'} {label}
      </button>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        disabled={disabled}
        value={pct}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        style={{ accentColor: accent }}
        className="h-1.5 flex-1 min-w-[60px] cursor-pointer disabled:cursor-not-allowed"
      />
      <span className="w-10 shrink-0 text-right font-mono text-[10px] text-[#999]">
        {hint || `${pct}%`}
      </span>
    </div>
  );
}

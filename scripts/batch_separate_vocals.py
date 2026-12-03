#!/usr/bin/env python3
"""
粤教花城版六年级上册（G6A）本地全自动批量干声分离 + 质检脚本
适用设备：Apple Silicon Mac（M 系列 MPS 加速，替代手动网页上传 mvsep.com）

首次运行前安装开源分离引擎（建议在独立 venv 中安装）：
  python3.11 -m venv .venv-audio
  source .venv-audio/bin/activate
  pip install "audio-separator[cpu]" imageio-ffmpeg librosa soundfile numpy

运行示例：
  python scripts/batch_separate_vocals.py \
    --audio-dir "/Users/mac/Documents/WPS云文档文件夹/音乐教育教学/（新）粤教花城版小学音乐电子教材（持续更新）/六上音频" \
    --out "scripts/output/G6A"
"""

import argparse
import os
import shutil
import subprocess
import sys

DEFAULT_AUDIO_DIR = (
    "/Users/mac/Documents/WPS云文档文件夹/音乐教育教学/"
    "（新）粤教花城版小学音乐电子教材（持续更新）/六上音频"
)

# 与 mvsep.com 榜单同款 SOTA 人声分离模型（对童声合唱与民歌分离极干净）
DEFAULT_MODEL = "model_bs_roformer_ep_317_sdr_12.9755.ckpt"

G6A_AUDIO_MAP = [
    {"code": "g6a-01", "title": "东方红", "demo": "1.东方红（演唱）.mp3", "acc": "2.东方红（伴奏）.mp3", "parts": {"main": "1.东方红（演唱）.mp3"}},
    {"code": "g6a-02", "title": "二月里来", "demo": "4.二月里来（演唱）.mp3", "acc": "5.二月里来（伴奏）.mp3", "parts": {"main": "4.二月里来（演唱）.mp3"}},
    {"code": "g6a-03", "title": "红星歌", "demo": "1.红星歌（演唱）.mp3", "acc": "2.红星歌（伴奏）.mp3", "parts": {"main": "1.红星歌（演唱）.mp3"}},
    {"code": "g6a-04", "title": "卡农歌", "demo": "9.卡农歌（二部轮唱）.mp3", "acc": "10.卡农歌（伴奏）.mp3", "parts": {"part1": "11.卡农歌（一声部）.mp3", "part2": "12.卡农歌（二声部）.mp3"}},
    {"code": "g6a-05", "title": "小小鲤鱼粉红鳃", "demo": "1.小小鲤鱼粉红鳃（演唱）.mp3", "acc": "2.小小鲤鱼粉红鳃（伴奏）.mp3", "parts": {"main": "1.小小鲤鱼粉红鳃（演唱）.mp3"}},
    {"code": "g6a-06", "title": "凤阳花鼓", "demo": "4.凤阳花鼓（演唱）.mp3", "acc": "5.凤阳花鼓（伴奏）.mp3", "parts": {"main": "4.凤阳花鼓（演唱）.mp3"}},
    {"code": "g6a-07", "title": "一粒下土一棵秧", "demo": "6.一粒下土一棵秧（演唱）.mp3", "acc": "7.一粒下土一棵秧（伴奏）.mp3", "parts": {"main": "6.一粒下土一棵秧（演唱）.mp3"}},
    {"code": "g6a-08", "title": "浏阳河", "demo": "8.浏阳河（演唱）.mp3", "acc": "9.浏阳河（伴奏）.mp3", "parts": {"main": "8.浏阳河（演唱）.mp3"}},
    {"code": "g6a-09", "title": "盼红军", "demo": "10.盼红军（演唱）.mp3", "acc": "11.盼红军（伴奏）.mp3", "parts": {"main": "10.盼红军（演唱）.mp3"}},
    {"code": "g6a-10", "title": "快乐的农夫", "demo": "3.快乐的农夫（演唱）.mp3", "acc": "4.快乐的农夫（伴奏）.mp3", "parts": {"main": "3.快乐的农夫（演唱）.mp3"}},
    {"code": "g6a-11", "title": "乡间的小路", "demo": "5.乡间的小路（演唱）.mp3", "acc": "6.乡间的小路（伴奏）.mp3", "parts": {"main": "5.乡间的小路（演唱）.mp3"}},
    {"code": "g6a-12", "title": "可爱的家", "demo": "1.可爱的家（合唱）.mp3", "acc": "2.可爱的家（伴奏）.mp3", "parts": {"part1": "3.可爱的家（一声部）.mp3", "part2": "4.可爱的家（二声部）.mp3"}},
    {"code": "g6a-13", "title": "海鸥", "demo": "5.海鸥（演唱）.mp3", "acc": "6.海鸥（伴奏）.mp3", "parts": {"part1": "7.海鸥（一声部）.mp3", "part2": "8.海鸥（二声部）.mp3"}},
    {"code": "g6a-14", "title": "采莲谣", "demo": "10.采莲谣（合唱）.mp3", "acc": "11.采莲谣（伴奏）.mp3", "parts": {"part1": "12.采莲谣（一声部）.mp3", "part2": "13.采莲谣（二声部）.mp3"}},
    {"code": "g6a-15", "title": "东北风", "demo": "1.东北风（演唱）.mp3", "acc": "2.东北风（伴奏）.mp3", "parts": {"main": "1.东北风（演唱）.mp3"}},
    {"code": "g6a-16", "title": "桔梗谣", "demo": "3.桔梗谣（演唱）.mp3", "acc": "4.桔梗谣（伴奏）.mp3", "parts": {"main": "3.桔梗谣（演唱）.mp3"}},
    {"code": "g6a-17", "title": "摇篮曲", "demo": "5.摇篮曲（演唱）.mp3", "acc": "6.摇篮曲（伴奏）.mp3", "parts": {"main": "5.摇篮曲（演唱）.mp3"}},
    {"code": "g6a-18", "title": "打渔杀家（选段）", "demo": "2.打渔杀家（选段-演唱）.mp3", "acc": "3.打渔杀家（选段-伴奏）.mp3", "parts": {"main": "2.打渔杀家（选段-演唱）.mp3"}},
    {"code": "g6a-19", "title": "小放牛", "demo": "1.小放牛（演唱）.mp3", "acc": "2.小放牛（伴奏）.mp3", "parts": {"main": "1.小放牛（演唱）.mp3"}},
]


def ensure_ffmpeg_in_path():
    if shutil.which("ffmpeg"):
        return
    try:
        import imageio_ffmpeg  # type: ignore

        ff = imageio_ffmpeg.get_ffmpeg_exe()
        os.environ["PATH"] = os.path.dirname(ff) + os.pathsep + os.environ.get("PATH", "")
    except Exception:
        pass


def separate_vocal(input_mp3: str, output_mp3: str, model_name: str, tmp_dir: str):
    os.makedirs(tmp_dir, exist_ok=True)
    cmd = [
        "audio-separator",
        input_mp3,
        "--model_filename",
        model_name,
        "--single_stem",
        "Vocals",
        "--output_format",
        "MP3",
        "--output_bitrate",
        "128k",
        "--output_dir",
        tmp_dir,
    ]
    subprocess.run(cmd, check=True)
    # 找到最新产出的 Vocals MP3
    candidates = [
        os.path.join(tmp_dir, f)
        for f in os.listdir(tmp_dir)
        if f.lower().endswith(".mp3") and "vocal" in f.lower()
    ]
    if not candidates:
        candidates = [
            os.path.join(tmp_dir, f) for f in os.listdir(tmp_dir) if f.lower().endswith(".mp3")
        ]
    candidates.sort(key=os.path.getmtime, reverse=True)
    if not candidates:
        raise RuntimeError(f"分离完成但未找到输出文件：{tmp_dir}")
    shutil.move(candidates[0], output_mp3)


def check_audio_qc(voice_path: str, acc_path: str) -> str:
    try:
        import librosa  # type: ignore
        import numpy as np  # type: ignore

        y_v, sr_v = librosa.load(voice_path, sr=22050, mono=True)
        dur_v = len(y_v) / sr_v
        rms = librosa.feature.rms(y=y_v, frame_length=2048, hop_length=1102)[0]
        voiced_ratio = float(np.mean(rms > 0.015)) * 100.0
        dur_diff = 0.0
        if os.path.exists(acc_path):
            dur_a = librosa.get_duration(path=acc_path)
            dur_diff = abs(dur_v - dur_a)
        flag = "✅ 正常"
        if dur_diff > 0.4:
            flag = f"⚠️ 时长差 {dur_diff:.2f}s"
        elif voiced_ratio < 15.0:
            flag = f"🔴 有效发声率低 ({voiced_ratio:.1f}%)"
        return f"{flag} | 时长 {dur_v:.1f}s | 有效发声 {voiced_ratio:.1f}%"
    except Exception as e:
        return f"已生成（跳过质检：{e}）"


def main():
    parser = argparse.ArgumentParser(description="批量分离六年级上册 19 课干声并生成质检报告")
    parser.add_argument("--audio-dir", default=DEFAULT_AUDIO_DIR, help="六上官方音频目录")
    parser.add_argument("--out", default="scripts/output/G6A", help="输出目录")
    parser.add_argument("--model", default=DEFAULT_MODEL, help="audio-separator 模型名")
    parser.add_argument("--only", default="", help="仅处理指定编号（如 g6a-13），留空处理全部 19 首")
    parser.add_argument("--dry-run", action="store_true", help="仅检查源音频映射与文件完整性，不执行分离")
    args = parser.parse_args()

    ensure_ffmpeg_in_path()
    if not args.dry_run and not shutil.which("audio-separator"):
        print("❌ 未检测到 audio-separator 命令，请先按脚本顶部说明安装：")
        print('   python3.11 -m venv .venv-audio && source .venv-audio/bin/activate')
        print('   pip install "audio-separator[cpu]" imageio-ffmpeg')
        sys.exit(1)

    os.makedirs(args.out, exist_ok=True)
    report_lines = [
        "# 六年级上册（G6A）批量干声提取质检报告\n",
        "| 编号 | 曲目 | 轨道 | 状态与质检结果 |",
        "| --- | --- | --- | --- |",
    ]

    for item in G6A_AUDIO_MAP:
        if args.only and item["code"] != args.only:
            continue
        folder = os.path.join(args.out, f"{item['code']}_{item['title']}")
        os.makedirs(folder, exist_ok=True)

        demo_src = os.path.join(args.audio_dir, item["demo"])
        acc_src = os.path.join(args.audio_dir, item["acc"])
        demo_dst = os.path.join(folder, "demo.mp3")
        acc_dst = os.path.join(folder, "accompaniment.mp3")

        missing = [p for p in [demo_src, acc_src] if not os.path.exists(p)]
        for part_id, fname in item["parts"].items():
            p_src = os.path.join(args.audio_dir, fname)
            if not os.path.exists(p_src):
                missing.append(p_src)

        if missing:
            print(f"⚠️ {item['code']} 《{item['title']}》缺少源文件：{missing}")
            report_lines.append(f"| {item['code']} | {item['title']} | - | ❌ 缺源文件 |")
            continue

        if args.dry_run:
            print(f"🔎 {item['code']} 《{item['title']}》源文件核验通过（{len(item['parts'])} 条待分离轨道）")
            continue

        shutil.copy2(demo_src, demo_dst)
        shutil.copy2(acc_src, acc_dst)

        for part_id, fname in item["parts"].items():
            p_src = os.path.join(args.audio_dir, fname)
            # 二声部同时保留该声部原始示范供试听/抗干扰陪唱
            if part_id in ("part1", "part2"):
                shutil.copy2(p_src, os.path.join(folder, f"demo_{part_id}.mp3"))

            voice_dst = os.path.join(folder, f"voice_{part_id}.mp3")
            if os.path.exists(voice_dst):
                print(f"⏭️  跳过已存在：{voice_dst}")
            else:
                print(f"🎙️ 分离中：{item['code']} 《{item['title']}》 [{part_id}] ...")
                tmp_dir = os.path.join(folder, "_tmp_sep")
                separate_vocal(p_src, voice_dst, args.model, tmp_dir)
                shutil.rmtree(tmp_dir, ignore_errors=True)

            qc = check_audio_qc(voice_dst, acc_dst)
            print(f"   -> {qc}")
            report_lines.append(f"| {item['code']} | {item['title']} | {part_id} | {qc} |")

    if not args.dry_run:
        report_path = os.path.join(args.out, "qc_report.md")
        with open(report_path, "w", encoding="utf-8") as f:
            f.write("\n".join(report_lines) + "\n")
        print(f"\n🎉 全部处理完成！质检报告已写入：{report_path}")


if __name__ == "__main__":
    main()

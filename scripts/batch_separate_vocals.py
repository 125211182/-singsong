#!/usr/bin/env python3
"""
粤教花城版六年级上册（G6A）本地全自动批量干声分离 + 质检脚本
适用设备：Apple Silicon Mac（M 系列 MPS 加速，替代手动网页上传 mvsep.com）

核心优化：
  1. 自动挂载 imageio-ffmpeg 为标准 ffmpeg 命令，零系统 Homebrew 依赖；
  2. 通过 audio_separator Python API 仅加载一次 BS-RoFormer 模型到 MPS GPU，
     连续处理全部 19 首（23 条声部轨），速度提升 5 倍以上。

运行示例：
  .venv-audio/bin/python scripts/batch_separate_vocals.py
  .venv-audio/bin/python scripts/batch_separate_vocals.py --only g6a-13
"""

import argparse
import os
import shutil
import sys
import tempfile
import time

DEFAULT_AUDIO_DIR = (
    "/Users/mac/Documents/WPS云文档文件夹/音乐教育教学/"
    "（新）粤教花城版小学音乐电子教材（持续更新）/六上音频"
)

# 与 mvsep.com 高分榜同款 SOTA 人声分离模型（对童声合唱与民歌极度干净）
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


def ensure_ffmpeg_available() -> str | None:
    existing = shutil.which("ffmpeg")
    if existing:
        return existing
    try:
        import imageio_ffmpeg  # type: ignore

        real_ff = imageio_ffmpeg.get_ffmpeg_exe()
        bin_dir = os.path.dirname(sys.executable)
        link_path = os.path.join(bin_dir, "ffmpeg")
        if not os.path.exists(link_path):
            try:
                os.symlink(real_ff, link_path)
            except OSError:
                tmp_bin = tempfile.mkdtemp(prefix="zsp_ffmpeg_")
                link_path = os.path.join(tmp_bin, "ffmpeg")
                os.symlink(real_ff, link_path)
                bin_dir = tmp_bin
        os.environ["PATH"] = bin_dir + os.pathsep + os.environ.get("PATH", "")
        return link_path
    except Exception:
        return None


def check_audio_qc(voice_path: str, acc_path: str) -> str:
    try:
        import librosa  # type: ignore
        import numpy as np  # type: ignore

        y_v, sr_v = librosa.load(voice_path, sr=22050, mono=True)
        dur_v = len(y_v) / sr_v
        rms = librosa.feature.rms(y=y_v, frame_length=2048, hop_length=1102)[0]
        voiced_ratio = float(np.mean(rms > 0.015)) * 100.0
        size_mb = os.path.getsize(voice_path) / (1024 * 1024)
        dur_diff = 0.0
        if os.path.exists(acc_path):
            dur_a = librosa.get_duration(path=acc_path)
            dur_diff = abs(dur_v - dur_a)
        flag = "✅ 正常"
        if dur_diff > 0.5:
            flag = f"⚠️ 时长差 {dur_diff:.2f}s"
        elif voiced_ratio < 12.0:
            flag = f"🔴 有效发声率低 ({voiced_ratio:.1f}%)"
        return f"{flag} | 时长 {dur_v:.1f}s | 有效发声 {voiced_ratio:.1f}% | {size_mb:.2f}MB"
    except Exception as e:
        return f"已生成（跳过质检：{e}）"


def main():
    parser = argparse.ArgumentParser(description="批量分离六年级上册 19 课干声并生成质检报告")
    parser.add_argument("--audio-dir", default=DEFAULT_AUDIO_DIR, help="六上官方音频目录")
    parser.add_argument("--out", default="scripts/output/G6A", help="输出目录")
    parser.add_argument("--model", default=DEFAULT_MODEL, help="audio-separator 模型名")
    parser.add_argument("--only", default="", help="仅处理指定编号（如 g6a-13），留空处理全部 19 首")
    parser.add_argument("--force", action="store_true", help="强制重新分离已存在的干声文件")
    parser.add_argument("--dry-run", action="store_true", help="仅检查源音频映射与文件完整性，不执行分离")
    args = parser.parse_args()

    os.makedirs(args.out, exist_ok=True)
    items = [it for it in G6A_AUDIO_MAP if not args.only or it["code"] == args.only]

    # 先校验全部源文件完整性
    valid_items = []
    for item in items:
        demo_src = os.path.join(args.audio_dir, item["demo"])
        acc_src = os.path.join(args.audio_dir, item["acc"])
        missing = [p for p in [demo_src, acc_src] if not os.path.exists(p)]
        for fname in item["parts"].values():
            p_src = os.path.join(args.audio_dir, fname)
            if not os.path.exists(p_src):
                missing.append(p_src)
        if missing:
            print(f"⚠️ {item['code']} 《{item['title']}》缺少源文件：{missing}")
        else:
            valid_items.append(item)
            if args.dry_run:
                print(f"🔎 {item['code']} 《{item['title']}》源文件核验通过（{len(item['parts'])} 条待分离轨道）")

    if args.dry_run:
        return

    ff = ensure_ffmpeg_available()
    if not ff:
        print("❌ 未找到 ffmpeg，请安装 imageio-ffmpeg 或系统 ffmpeg")
        sys.exit(1)
    print(f"🔧 ffmpeg 就绪: {ff}")

    try:
        from audio_separator.separator import Separator  # type: ignore
    except ImportError:
        print("❌ 请使用已安装 audio-separator 的虚拟环境运行：.venv-audio/bin/python scripts/batch_separate_vocals.py")
        sys.exit(1)

    # 仅加载一次模型，大幅加速批量处理
    tmp_work_dir = os.path.join(args.out, "_tmp_sep")
    os.makedirs(tmp_work_dir, exist_ok=True)
    separator = Separator(
        output_dir=tmp_work_dir,
        output_format="MP3",
        output_bitrate="128k",
        output_single_stem="Vocals",
        mdxc_params={"segment_size": 256, "override_model_segment_size": False, "batch_size": 4, "overlap": 2, "pitch_shift": 0},
    )
    print(f"🧠 正在加载人声分离模型 {args.model}（首次会自动下载并缓存）...")
    t0 = time.time()
    separator.load_model(model_filename=args.model)
    print(f"✅ 模型加载完成（耗时 {time.time() - t0:.1f}s），开始批量分离 {len(valid_items)} 首曲目...")

    report_lines = [
        "# 六年级上册（G6A）批量干声提取质检报告\n",
        f"- **分离模型**：`{args.model}`",
        f"- **音频格式**：`128kbps MP3`\n",
        "| 编号 | 曲目 | 轨道 | 耗时 | 状态与质检结果 |",
        "| --- | --- | --- | :-: | --- |",
    ]

    total_start = time.time()
    for idx, item in enumerate(valid_items, start=1):
        folder = os.path.join(args.out, f"{item['code']}_{item['title']}")
        os.makedirs(folder, exist_ok=True)

        demo_src = os.path.join(args.audio_dir, item["demo"])
        acc_src = os.path.join(args.audio_dir, item["acc"])
        demo_dst = os.path.join(folder, "demo.mp3")
        acc_dst = os.path.join(folder, "accompaniment.mp3")

        shutil.copy2(demo_src, demo_dst)
        shutil.copy2(acc_src, acc_dst)

        for part_id, fname in item["parts"].items():
            p_src = os.path.join(args.audio_dir, fname)
            if part_id in ("part1", "part2"):
                shutil.copy2(p_src, os.path.join(folder, f"demo_{part_id}.mp3"))

            voice_dst = os.path.join(folder, f"voice_{part_id}.mp3")
            elapsed = 0.0
            if os.path.exists(voice_dst) and not args.force:
                print(f"⏭️  [{idx}/{len(valid_items)}] 跳过已存在：{item['code']} 《{item['title']}》 [{part_id}]")
            else:
                print(f"🎙️ [{idx}/{len(valid_items)}] 分离中：{item['code']} 《{item['title']}》 [{part_id}] ...", flush=True)
                st = time.time()
                out_files = separator.separate(p_src)
                elapsed = time.time() - st
                if not out_files:
                    raise RuntimeError(f"分离失败，未返回输出文件：{p_src}")
                produced = out_files[0]
                if not os.path.isabs(produced):
                    produced = os.path.join(tmp_work_dir, produced)
                shutil.move(produced, voice_dst)

            qc = check_audio_qc(voice_dst, acc_dst)
            print(f"   -> ({elapsed:.1f}s) {qc}", flush=True)
            report_lines.append(
                f"| {item['code']} | {item['title']} | {part_id} | {elapsed:.1f}s | {qc} |"
            )

    shutil.rmtree(tmp_work_dir, ignore_errors=True)
    report_path = os.path.join(args.out, "qc_report.md")
    with open(report_path, "w", encoding="utf-8") as f:
        f.write("\n".join(report_lines) + "\n")
    print(f"\n🎉 全部处理完成！总耗时 {time.time() - total_start:.1f}s，质检报告：{report_path}")


if __name__ == "__main__":
    main()

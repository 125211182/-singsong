#!/usr/bin/env python3
"""
粤教花城版六年级上册（G6A）乐谱 PDF 全自动高清切图脚本
依赖：PyMuPDF (fitz) —— 本机已预装

用法：
  python3 scripts/extract_g6a_scores.py \
    --pdf "/Users/mac/Documents/WPS云文档文件夹/音乐教育教学/（新）粤教花城版小学音乐电子教材（持续更新）/（已压缩）《音乐（简谱）六年级上册》24.4.28 (1).pdf" \
    --out "scripts/output/G6A"
"""

import argparse
import json
import os
import fitz  # PyMuPDF

DEFAULT_PDF = (
    "/Users/mac/Documents/WPS云文档文件夹/音乐教育教学/"
    "（新）粤教花城版小学音乐电子教材（持续更新）/"
    "（已压缩）《音乐（简谱）六年级上册》24.4.28 (1).pdf"
)

G6A_LESSONS = [
    {"code": "g6a-01", "unitNo": 1, "unitName": "追寻红色的印迹（七）", "lessonOrder": 1, "title": "东方红", "lessonType": "core_singing", "voiceMode": "unison", "pages": [7]},
    {"code": "g6a-02", "unitNo": 1, "unitName": "追寻红色的印迹（七）", "lessonOrder": 2, "title": "二月里来", "lessonType": "core_singing", "voiceMode": "unison", "pages": [9]},
    {"code": "g6a-03", "unitNo": 2, "unitName": "音乐的织体", "lessonOrder": 1, "title": "红星歌", "lessonType": "core_singing", "voiceMode": "unison", "pages": [11, 12], "isFreeSample": True},
    {"code": "g6a-04", "unitNo": 2, "unitName": "音乐的织体", "lessonOrder": 2, "title": "卡农歌", "lessonType": "two_part_choir", "voiceMode": "two_part", "pages": [15]},
    {"code": "g6a-05", "unitNo": 4, "unitName": "多彩的乡音", "lessonOrder": 1, "title": "小小鲤鱼粉红鳃", "lessonType": "core_singing", "voiceMode": "unison", "pages": [25]},
    {"code": "g6a-06", "unitNo": 4, "unitName": "多彩的乡音", "lessonOrder": 2, "title": "凤阳花鼓", "lessonType": "performance_rhythm", "voiceMode": "unison", "pages": [26]},
    {"code": "g6a-07", "unitNo": 4, "unitName": "多彩的乡音", "lessonOrder": 3, "title": "一粒下土一棵秧", "lessonType": "extended_singing", "voiceMode": "unison", "pages": [27]},
    {"code": "g6a-08", "unitNo": 4, "unitName": "多彩的乡音", "lessonOrder": 4, "title": "浏阳河", "lessonType": "core_singing", "voiceMode": "unison", "pages": [28]},
    {"code": "g6a-09", "unitNo": 4, "unitName": "多彩的乡音", "lessonOrder": 5, "title": "盼红军", "lessonType": "extended_singing", "voiceMode": "unison", "pages": [29]},
    {"code": "g6a-10", "unitNo": 5, "unitName": "音乐的色彩", "lessonOrder": 1, "title": "快乐的农夫", "lessonType": "core_singing", "voiceMode": "unison", "pages": [35]},
    {"code": "g6a-11", "unitNo": 5, "unitName": "音乐的色彩", "lessonOrder": 2, "title": "乡间的小路", "lessonType": "core_singing", "voiceMode": "unison", "pages": [36, 37]},
    {"code": "g6a-12", "unitNo": 6, "unitName": "合唱的魅力（五）", "lessonOrder": 1, "title": "可爱的家", "lessonType": "two_part_choir", "voiceMode": "two_part", "pages": [43, 44]},
    {"code": "g6a-13", "unitNo": 6, "unitName": "合唱的魅力（五）", "lessonOrder": 2, "title": "海鸥", "lessonType": "two_part_choir", "voiceMode": "two_part", "pages": [45], "isFreeSample": True},
    {"code": "g6a-14", "unitNo": 6, "unitName": "合唱的魅力（五）", "lessonOrder": 3, "title": "采莲谣", "lessonType": "two_part_choir", "voiceMode": "two_part", "pages": [47]},
    {"code": "g6a-15", "unitNo": 7, "unitName": "民族音乐花环（一）", "lessonOrder": 1, "title": "东北风", "lessonType": "extended_singing", "voiceMode": "unison", "pages": [51]},
    {"code": "g6a-16", "unitNo": 7, "unitName": "民族音乐花环（一）", "lessonOrder": 2, "title": "桔梗谣", "lessonType": "performance_rhythm", "voiceMode": "unison", "pages": [52]},
    {"code": "g6a-17", "unitNo": 7, "unitName": "民族音乐花环（一）", "lessonOrder": 3, "title": "摇篮曲", "lessonType": "core_singing", "voiceMode": "unison", "pages": [53]},
    {"code": "g6a-18", "unitNo": 8, "unitName": "艺术·戏曲", "lessonOrder": 1, "title": "打渔杀家（选段）", "lessonType": "opera_practice", "voiceMode": "unison", "pages": [58]},
    {"code": "g6a-19", "unitNo": 9, "unitName": "艺术·实践", "lessonOrder": 1, "title": "小放牛", "lessonType": "opera_practice", "voiceMode": "unison", "pages": [61, 62, 63, 64, 65]},
]


def main():
    parser = argparse.ArgumentParser(description="提取粤教花城版六年级上册全部 19 课乐谱 PNG")
    parser.add_argument("--pdf", default=DEFAULT_PDF, help="六年级上册电子课本 PDF 路径")
    parser.add_argument("--out", default="scripts/output/G6A", help="输出根目录")
    parser.add_argument("--zoom", type=float, default=2.4, help="渲染倍率（默认 2.4，清晰适配希沃大屏）")
    args = parser.parse_args()

    if not os.path.exists(args.pdf):
        raise FileNotFoundError(f"未找到 PDF 文件：{args.pdf}")

    doc = fitz.open(args.pdf)
    matrix = fitz.Matrix(args.zoom, args.zoom)
    os.makedirs(args.out, exist_ok=True)

    total_pages = 0
    for lesson in G6A_LESSONS:
        folder = os.path.join(args.out, f"{lesson['code']}_{lesson['title']}")
        os.makedirs(folder, exist_ok=True)
        score_files = []
        for idx, page_num in enumerate(lesson["pages"], start=1):
            page = doc[page_num - 1]
            # 自动采用 PDF TrimBox 裁切掉印刷出血线、顶部校色条与底部排版页脚
            clip = page.trimbox if page.trimbox and page.trimbox.width < page.mediabox.width else page.cropbox
            pix = page.get_pixmap(matrix=matrix, clip=clip, alpha=False)
            out_name = f"score_{idx:02d}.png"
            out_path = os.path.join(folder, out_name)
            pix.save(out_path)
            score_files.append(out_name)
            total_pages += 1

        meta_path = os.path.join(folder, "meta.json")
        meta = {**lesson, "bookCode": "G6A", "scoreFiles": score_files}
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)

        print(f"✅ {lesson['code']} 《{lesson['title']}》 -> 导出 {len(score_files)} 页乐谱")

    print(f"\n🎉 完成！共处理 {len(G6A_LESSONS)} 首曲目、{total_pages} 页高清乐谱，输出至：{args.out}")


if __name__ == "__main__":
    main()

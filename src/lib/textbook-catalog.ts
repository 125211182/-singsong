// ================= 粤教花城版教材曲库元数据与共享类型 =================
import type { MelodyPoint } from '@/lib/audio-analysis';

export type LessonType =
  | 'core_singing'
  | 'two_part_choir'
  | 'performance_rhythm'
  | 'opera_practice'
  | 'extended_singing';

export type VoiceMode = 'unison' | 'two_part';
export type SongStatus = 'draft' | 'published' | 'archived';
export type BookAvailability = 'available' | 'upcoming';

export interface TextbookBookMeta {
  code: string; // G1A ~ G6B
  edition: string;
  stage: '小学' | '初中';
  grade: number;
  semester: '上册' | '下册';
  label: string; // 如 "六年级上册"
  shortLabel: string; // 如 "六上"
  versionTag: string; // 如 "2024新版" / "下学期更新"
  availability: BookAvailability;
  isPilot?: boolean;
  plannedSongCount?: number;
}

export interface SongVoicePart {
  id: string; // 'main' | 'part1' | 'part2'
  label: string; // '主旋律' | '一声部' | '二声部'
  voiceKey: string; // 对象存储永久 key（纯净干声）
  demoKey?: string; // 可选：该声部原唱/示范 key（如二声部带琴范唱）
  melodyData?: MelodyPoint[]; // 预提取标准旋律
  duration?: number;
  // 运行时签发的临时访问 URL（不入库）
  voiceUrl?: string;
  demoUrl?: string;
}

export interface PhraseMeta {
  id: number;
  label: string;
  startTime: number;
  endTime: number;
}

export interface TextbookSongSummary {
  id: string;
  edition: string;
  stage: string;
  grade: number;
  semester: string;
  bookCode: string;
  unitNo: number;
  unitName: string;
  lessonOrder: number;
  title: string;
  subtitle?: string | null;
  lessonType: LessonType;
  voiceMode: VoiceMode;
  keySignature?: string | null;
  timeSignature?: string | null;
  bpm?: number | null;
  duration?: number | null;
  tolerance?: number | null;
  teachingTips?: string | null;
  tags: string[];
  hasDemo: boolean;
  hasAccompaniment: boolean;
  scorePageCount: number;
  partCount: number;
  partLabels: string[];
  coverUrl?: string | null;
  isFreeSample: boolean;
  offlineCreditCost: number;
  status: SongStatus;
  playCount: number;
  updatedAt?: string;
}

export interface TextbookSongDetail extends TextbookSongSummary {
  demoKey?: string | null;
  accompanimentKey?: string | null;
  scoreImageKeys: string[];
  demoUrl?: string | null;
  accompanimentUrl?: string | null;
  scoreImageUrls: string[];
  parts: SongVoicePart[];
  phrasesMeta?: PhraseMeta[] | null;
}

export interface UserProfileSummary {
  id: string;
  email: string;
  displayName?: string | null;
  schoolName?: string | null;
  role: 'teacher' | 'editor' | 'admin';
  membershipPlan: 'free' | 'semester' | 'yearly';
  membershipExpiresAt?: string | null;
  credits: number;
  freeOfflineQuota: number;
  isAdmin: boolean;
}

export const DEFAULT_EDITION = '粤教花城版（新版）';

export const LESSON_TYPE_META: Record<
  LessonType,
  { label: string; color: string; bg: string; border: string }
> = {
  core_singing: {
    label: '核心演唱',
    color: '#30d158',
    bg: 'rgba(48, 209, 88, 0.14)',
    border: 'rgba(48, 209, 88, 0.35)',
  },
  two_part_choir: {
    label: '二声部合唱',
    color: '#bf5af2',
    bg: 'rgba(191, 90, 242, 0.16)',
    border: 'rgba(191, 90, 242, 0.4)',
  },
  performance_rhythm: {
    label: '表演律动',
    color: '#ffd60a',
    bg: 'rgba(255, 214, 10, 0.14)',
    border: 'rgba(255, 214, 10, 0.35)',
  },
  opera_practice: {
    label: '戏曲实践',
    color: '#ff9f0a',
    bg: 'rgba(255, 159, 10, 0.14)',
    border: 'rgba(255, 159, 10, 0.35)',
  },
  extended_singing: {
    label: '拓展学唱',
    color: '#64d2ff',
    bg: 'rgba(100, 210, 255, 0.14)',
    border: 'rgba(100, 210, 255, 0.35)',
  },
};

export const YUEJIAO_BOOKS: TextbookBookMeta[] = [
  {
    code: 'G1A',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 1,
    semester: '上册',
    label: '一年级上册',
    shortLabel: '一上',
    versionTag: '2024秋新版',
    availability: 'available',
  },
  {
    code: 'G1B',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 1,
    semester: '下册',
    label: '一年级下册',
    shortLabel: '一下',
    versionTag: '2025春新版',
    availability: 'available',
  },
  {
    code: 'G2A',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 2,
    semester: '上册',
    label: '二年级上册',
    shortLabel: '二上',
    versionTag: '2025秋新版',
    availability: 'available',
  },
  {
    code: 'G2B',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 2,
    semester: '下册',
    label: '二年级下册',
    shortLabel: '二下',
    versionTag: '2026新版',
    availability: 'available',
  },
  {
    code: 'G3A',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 3,
    semester: '上册',
    label: '三年级上册',
    shortLabel: '三上',
    versionTag: '2025秋新版',
    availability: 'available',
  },
  {
    code: 'G3B',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 3,
    semester: '下册',
    label: '三年级下册',
    shortLabel: '三下',
    versionTag: '2026新版',
    availability: 'available',
  },
  {
    code: 'G4A',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 4,
    semester: '上册',
    label: '四年级上册',
    shortLabel: '四上',
    versionTag: '新版简谱',
    availability: 'available',
  },
  {
    code: 'G4B',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 4,
    semester: '下册',
    label: '四年级下册',
    shortLabel: '四下',
    versionTag: '下学期更新',
    availability: 'upcoming',
  },
  {
    code: 'G5A',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 5,
    semester: '上册',
    label: '五年级上册',
    shortLabel: '五上',
    versionTag: '新版简谱',
    availability: 'available',
  },
  {
    code: 'G5B',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 5,
    semester: '下册',
    label: '五年级下册',
    shortLabel: '五下',
    versionTag: '下学期更新',
    availability: 'upcoming',
  },
  {
    code: 'G6A',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 6,
    semester: '上册',
    label: '六年级上册',
    shortLabel: '六上',
    versionTag: '样板首推 · 19课',
    availability: 'available',
    isPilot: true,
    plannedSongCount: 19,
  },
  {
    code: 'G6B',
    edition: DEFAULT_EDITION,
    stage: '小学',
    grade: 6,
    semester: '下册',
    label: '六年级下册',
    shortLabel: '六下',
    versionTag: '下学期更新',
    availability: 'upcoming',
  },
];

export function getBookByCode(code: string): TextbookBookMeta | undefined {
  return YUEJIAO_BOOKS.find((b) => b.code.toUpperCase() === code.toUpperCase());
}

export interface PresetLessonTemplate {
  code: string;
  bookCode: string;
  unitNo: number;
  unitName: string;
  lessonOrder: number;
  title: string;
  subtitle?: string;
  lessonType: LessonType;
  voiceMode: VoiceMode;
  pdfPages: number[]; // 1-based PDF 页码
  isFreeSample?: boolean;
}

// 1 号标杆样板册：粤教花城版六年级上册（2024.4 新版简谱）全部 19 首可评测曲目模板
export const G6A_PRESET_LESSONS: PresetLessonTemplate[] = [
  {
    code: 'g6a-01',
    bookCode: 'G6A',
    unitNo: 1,
    unitName: '追寻红色的印迹（七）',
    lessonOrder: 1,
    title: '东方红',
    lessonType: 'core_singing',
    voiceMode: 'unison',
    pdfPages: [7],
  },
  {
    code: 'g6a-02',
    bookCode: 'G6A',
    unitNo: 1,
    unitName: '追寻红色的印迹（七）',
    lessonOrder: 2,
    title: '二月里来',
    lessonType: 'core_singing',
    voiceMode: 'unison',
    pdfPages: [9],
  },
  {
    code: 'g6a-03',
    bookCode: 'G6A',
    unitNo: 2,
    unitName: '音乐的织体',
    lessonOrder: 1,
    title: '红星歌',
    subtitle: '电影《闪闪的红星》主题歌',
    lessonType: 'core_singing',
    voiceMode: 'unison',
    pdfPages: [11],
    isFreeSample: true,
  },
  {
    code: 'g6a-04',
    bookCode: 'G6A',
    unitNo: 2,
    unitName: '音乐的织体',
    lessonOrder: 2,
    title: '卡农歌',
    subtitle: '二部轮唱',
    lessonType: 'two_part_choir',
    voiceMode: 'two_part',
    pdfPages: [15],
  },
  {
    code: 'g6a-05',
    bookCode: 'G6A',
    unitNo: 4,
    unitName: '多彩的乡音',
    lessonOrder: 1,
    title: '小小鲤鱼粉红鳃',
    lessonType: 'core_singing',
    voiceMode: 'unison',
    pdfPages: [25],
  },
  {
    code: 'g6a-06',
    bookCode: 'G6A',
    unitNo: 4,
    unitName: '多彩的乡音',
    lessonOrder: 2,
    title: '凤阳花鼓',
    subtitle: '歌舞表演',
    lessonType: 'performance_rhythm',
    voiceMode: 'unison',
    pdfPages: [26],
  },
  {
    code: 'g6a-07',
    bookCode: 'G6A',
    unitNo: 4,
    unitName: '多彩的乡音',
    lessonOrder: 3,
    title: '一粒下土一棵秧',
    lessonType: 'extended_singing',
    voiceMode: 'unison',
    pdfPages: [27],
  },
  {
    code: 'g6a-08',
    bookCode: 'G6A',
    unitNo: 4,
    unitName: '多彩的乡音',
    lessonOrder: 4,
    title: '浏阳河',
    lessonType: 'core_singing',
    voiceMode: 'unison',
    pdfPages: [28],
  },
  {
    code: 'g6a-09',
    bookCode: 'G6A',
    unitNo: 4,
    unitName: '多彩的乡音',
    lessonOrder: 5,
    title: '盼红军',
    lessonType: 'extended_singing',
    voiceMode: 'unison',
    pdfPages: [29],
  },
  {
    code: 'g6a-10',
    bookCode: 'G6A',
    unitNo: 5,
    unitName: '音乐的色彩',
    lessonOrder: 1,
    title: '快乐的农夫',
    lessonType: 'core_singing',
    voiceMode: 'unison',
    pdfPages: [35],
  },
  {
    code: 'g6a-11',
    bookCode: 'G6A',
    unitNo: 5,
    unitName: '音乐的色彩',
    lessonOrder: 2,
    title: '乡间的小路',
    lessonType: 'core_singing',
    voiceMode: 'unison',
    pdfPages: [36, 37],
  },
  {
    code: 'g6a-12',
    bookCode: 'G6A',
    unitNo: 6,
    unitName: '合唱的魅力（五）',
    lessonOrder: 1,
    title: '可爱的家',
    subtitle: '二声部合唱',
    lessonType: 'two_part_choir',
    voiceMode: 'two_part',
    pdfPages: [43, 44],
  },
  {
    code: 'g6a-13',
    bookCode: 'G6A',
    unitNo: 6,
    unitName: '合唱的魅力（五）',
    lessonOrder: 2,
    title: '海鸥',
    subtitle: '二声部合唱',
    lessonType: 'two_part_choir',
    voiceMode: 'two_part',
    pdfPages: [45, 46],
    isFreeSample: true,
  },
  {
    code: 'g6a-14',
    bookCode: 'G6A',
    unitNo: 6,
    unitName: '合唱的魅力（五）',
    lessonOrder: 3,
    title: '采莲谣',
    subtitle: '二声部合唱 · 律动',
    lessonType: 'two_part_choir',
    voiceMode: 'two_part',
    pdfPages: [47],
  },
  {
    code: 'g6a-15',
    bookCode: 'G6A',
    unitNo: 7,
    unitName: '民族音乐花环（一）',
    lessonOrder: 1,
    title: '东北风',
    lessonType: 'extended_singing',
    voiceMode: 'unison',
    pdfPages: [51],
  },
  {
    code: 'g6a-16',
    bookCode: 'G6A',
    unitNo: 7,
    unitName: '民族音乐花环（一）',
    lessonOrder: 2,
    title: '桔梗谣',
    subtitle: '歌舞表演',
    lessonType: 'performance_rhythm',
    voiceMode: 'unison',
    pdfPages: [52],
  },
  {
    code: 'g6a-17',
    bookCode: 'G6A',
    unitNo: 7,
    unitName: '民族音乐花环（一）',
    lessonOrder: 3,
    title: '摇篮曲',
    lessonType: 'core_singing',
    voiceMode: 'unison',
    pdfPages: [53],
  },
  {
    code: 'g6a-18',
    bookCode: 'G6A',
    unitNo: 8,
    unitName: '艺术·戏曲',
    lessonOrder: 1,
    title: '打渔杀家（选段）',
    subtitle: '京剧传统选段',
    lessonType: 'opera_practice',
    voiceMode: 'unison',
    pdfPages: [56, 57, 58],
  },
  {
    code: 'g6a-19',
    bookCode: 'G6A',
    unitNo: 9,
    unitName: '艺术·实践',
    lessonOrder: 1,
    title: '小放牛',
    subtitle: '京剧传统剧目',
    lessonType: 'opera_practice',
    voiceMode: 'unison',
    pdfPages: [60, 61, 62, 64, 65],
  },
];

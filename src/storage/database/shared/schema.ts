import {
  pgTable,
  serial,
  timestamp,
  varchar,
  text,
  jsonb,
  index,
  integer,
  boolean,
  doublePrecision,
  uuid,
} from "drizzle-orm/pg-core";

export const healthCheck = pgTable("health_check", {
  id: serial().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
});

// 分享数据表 - 与线上 Supabase 表 singing_shares 结构保持一致，扩展可选教材曲目关联
export const singingShares = pgTable(
  "singing_shares",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    // 干声音频URL（存储到对象存储后的访问地址）
    voiceUrl: text("voice_url").notNull(),
    // 伴奏音频URL
    accompanimentUrl: text("accompaniment_url"),
    // 乐谱图片URL
    scoreImageUrl: text("score_image_url"),
    // 学生评分历史数据（JSON格式，含录音 URL、评语、乐句明细、采样点）
    scores: jsonb("scores"),
    // 乐句扩展数据（JSON格式）
    phrases: jsonb("phrases"),
    // 可选：来源教材曲目ID与标题（教材课分享免重复上传伴奏乐谱）
    songId: varchar("song_id", { length: 64 }),
    songTitle: varchar("song_title", { length: 160 }),
    // 创建时间
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("singing_shares_created_at_idx").on(table.createdAt)]
);

// 教材歌唱评分项目库主表（所有媒体字段仅存永久对象存储 key，运行时动态签发 URL）
export const textbookSongs = pgTable(
  "textbook_songs",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    edition: varchar("edition", { length: 64 }).default("粤教花城版（新版）").notNull(),
    stage: varchar("stage", { length: 32 }).default("小学").notNull(),
    grade: integer("grade").notNull(), // 1 - 6
    semester: varchar("semester", { length: 16 }).notNull(), // 上册 / 下册
    bookCode: varchar("book_code", { length: 16 }).notNull(), // G1A ~ G6B
    unitNo: integer("unit_no").default(1).notNull(),
    unitName: varchar("unit_name", { length: 128 }).notNull(),
    lessonOrder: integer("lesson_order").default(1).notNull(),
    title: varchar("title", { length: 128 }).notNull(),
    subtitle: varchar("subtitle", { length: 128 }),
    // core_singing | two_part_choir | performance_rhythm | opera_practice | extended_singing
    lessonType: varchar("lesson_type", { length: 32 }).default("core_singing").notNull(),
    // unison | two_part
    voiceMode: varchar("voice_mode", { length: 24 }).default("unison").notNull(),
    keySignature: varchar("key_signature", { length: 32 }),
    timeSignature: varchar("time_signature", { length: 32 }),
    bpm: integer("bpm"),
    duration: doublePrecision("duration"),
    tolerance: doublePrecision("tolerance"), // 可选单曲容差覆盖
    teachingTips: text("teaching_tips"),
    tags: jsonb("tags").default([]).notNull(),
    // 对象存储永久 key
    demoKey: text("demo_key"), // 完整原唱/合唱范听 key
    accompanimentKey: text("accompaniment_key"), // 伴奏 key
    scoreImageKeys: jsonb("score_image_keys").default([]).notNull(), // 多页乐谱 keys
    // 声部轨定义 JSONB: [{ id, label, voiceKey, demoKey?, melodyData?, duration? }]
    parts: jsonb("parts").default([]).notNull(),
    // 可选标准乐句元信息 JSONB
    phrasesMeta: jsonb("phrases_meta"),
    // 商业化与运营字段
    isFreeSample: boolean("is_free_sample").default(false).notNull(),
    offlineCreditCost: integer("offline_credit_cost").default(5).notNull(),
    status: varchar("status", { length: 24 }).default("draft").notNull(), // draft | published | archived
    playCount: integer("play_count").default(0).notNull(),
    createdBy: varchar("created_by", { length: 128 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("textbook_songs_book_idx").on(table.bookCode, table.unitNo, table.lessonOrder),
    index("textbook_songs_status_idx").on(table.status),
  ]
);

// 教师与研究团队用户资料表（与 Supabase Auth auth.users.id 对应）
export const userProfiles = pgTable(
  "user_profiles",
  {
    id: uuid("id").primaryKey(),
    email: varchar("email", { length: 255 }).notNull(),
    displayName: varchar("display_name", { length: 128 }),
    schoolName: varchar("school_name", { length: 160 }),
    role: varchar("role", { length: 24 }).default("teacher").notNull(), // teacher | editor | admin
    membershipPlan: varchar("membership_plan", { length: 24 }).default("free").notNull(), // free | semester | yearly
    membershipExpiresAt: timestamp("membership_expires_at", { withTimezone: true }),
    credits: integer("credits").default(0).notNull(),
    freeOfflineQuota: integer("free_offline_quota").default(0).notNull(),
    activeDevices: jsonb("active_devices").default([]).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("user_profiles_email_idx").on(table.email)]
);

// 已买断权益记录（支持单课离线买断 / 整册离线买断，引擎升级后永久可重导）
export const userEntitlements = pgTable(
  "user_entitlements",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: uuid("user_id").notNull(),
    scopeType: varchar("scope_type", { length: 32 }).notNull(), // song_offline | book_offline
    targetId: varchar("target_id", { length: 64 }).notNull(), // songId 或 bookCode
    source: varchar("source", { length: 32 }).default("credits").notNull(), // credits | quota | redemption_code | admin_grant
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("user_entitlements_user_idx").on(table.userId, table.scopeType, table.targetId)]
);

// 声点流水账本
export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: uuid("user_id").notNull(),
    delta: integer("delta").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    reason: varchar("reason", { length: 128 }).notNull(),
    refId: varchar("ref_id", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("credit_ledger_user_idx").on(table.userId, table.createdAt)]
);

// 兑换码 / 激活码表（冷启动收款核心）
export const redemptionCodes = pgTable("redemption_codes", {
  code: varchar("code", { length: 32 }).primaryKey(),
  grantType: varchar("grant_type", { length: 32 }).notNull(), // semester_pass | yearly_pass | credits | book_offline
  grantValue: integer("grant_value").default(0).notNull(), // 天数或点数
  targetBookCode: varchar("target_book_code", { length: 16 }), // book_offline 时填写，如 G6A
  maxUses: integer("max_uses").default(1).notNull(),
  usedCount: integer("used_count").default(0).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  note: text("note"),
  createdBy: varchar("created_by", { length: 128 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

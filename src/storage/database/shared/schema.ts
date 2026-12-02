import { pgTable, serial, timestamp, varchar, text, jsonb, index } from "drizzle-orm/pg-core"

export const healthCheck = pgTable("health_check", {
	id: serial().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow(),
});

// 分享数据表 - 与线上 Supabase 表 singing_shares 结构保持一致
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
		// 创建时间
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [
		index("singing_shares_created_at_idx").on(table.createdAt),
	]
);

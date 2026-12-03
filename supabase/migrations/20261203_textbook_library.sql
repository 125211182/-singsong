-- 智声评 · 粤教花城版教材歌唱评分项目库 + 商业化权益底座 建表脚本
-- 可在 Supabase SQL Editor 中安全重复执行（幂等）

-- 1. 扩展现有分享表，支持关联教材曲目 ID（免重传伴奏与乐谱）
ALTER TABLE IF EXISTS public.singing_shares
  ADD COLUMN IF NOT EXISTS song_id VARCHAR(64),
  ADD COLUMN IF NOT EXISTS song_title VARCHAR(160);

-- 2. 教材歌唱评分项目库主表
CREATE TABLE IF NOT EXISTS public.textbook_songs (
  id VARCHAR(64) PRIMARY KEY,
  edition VARCHAR(64) NOT NULL DEFAULT '粤教花城版（新版）',
  stage VARCHAR(32) NOT NULL DEFAULT '小学',
  grade INTEGER NOT NULL,
  semester VARCHAR(16) NOT NULL,
  book_code VARCHAR(16) NOT NULL,
  unit_no INTEGER NOT NULL DEFAULT 1,
  unit_name VARCHAR(128) NOT NULL,
  lesson_order INTEGER NOT NULL DEFAULT 1,
  title VARCHAR(128) NOT NULL,
  subtitle VARCHAR(128),
  lesson_type VARCHAR(32) NOT NULL DEFAULT 'core_singing',
  voice_mode VARCHAR(24) NOT NULL DEFAULT 'unison',
  key_signature VARCHAR(32),
  time_signature VARCHAR(32),
  bpm INTEGER,
  duration DOUBLE PRECISION,
  tolerance DOUBLE PRECISION,
  teaching_tips TEXT,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  demo_key TEXT,
  accompaniment_key TEXT,
  score_image_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  parts JSONB NOT NULL DEFAULT '[]'::jsonb,
  phrases_meta JSONB,
  is_free_sample BOOLEAN NOT NULL DEFAULT FALSE,
  offline_credit_cost INTEGER NOT NULL DEFAULT 5,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  play_count INTEGER NOT NULL DEFAULT 0,
  created_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS textbook_songs_book_idx
  ON public.textbook_songs (book_code, unit_no, lesson_order);

CREATE INDEX IF NOT EXISTS textbook_songs_status_idx
  ON public.textbook_songs (status);

-- 3. 教师与研究团队资料表（与 auth.users 对应）
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  display_name VARCHAR(128),
  school_name VARCHAR(160),
  role VARCHAR(24) NOT NULL DEFAULT 'teacher',
  membership_plan VARCHAR(24) NOT NULL DEFAULT 'free',
  membership_expires_at TIMESTAMPTZ,
  credits INTEGER NOT NULL DEFAULT 0,
  free_offline_quota INTEGER NOT NULL DEFAULT 0,
  active_devices JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS user_profiles_email_idx
  ON public.user_profiles (email);

-- 4. 用户离线买断权益表
CREATE TABLE IF NOT EXISTS public.user_entitlements (
  id VARCHAR(36) PRIMARY KEY,
  user_id UUID NOT NULL,
  scope_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'credits',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS user_entitlements_user_idx
  ON public.user_entitlements (user_id, scope_type, target_id);

-- 5. 声点流水表
CREATE TABLE IF NOT EXISTS public.credit_ledger (
  id VARCHAR(36) PRIMARY KEY,
  user_id UUID NOT NULL,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason VARCHAR(128) NOT NULL,
  ref_id VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS credit_ledger_user_idx
  ON public.credit_ledger (user_id, created_at DESC);

-- 6. 兑换码 / 激活码表
CREATE TABLE IF NOT EXISTS public.redemption_codes (
  code VARCHAR(32) PRIMARY KEY,
  grant_type VARCHAR(32) NOT NULL,
  grant_value INTEGER NOT NULL DEFAULT 0,
  target_book_code VARCHAR(16),
  max_uses INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  note TEXT,
  created_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

// ================= 服务端账号鉴权与研究团队管理权限工具 =================
import crypto from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { getSupabaseClient, loadEnv } from '@/storage/database/supabase-client';
import type { UserProfileSummary } from '@/lib/textbook-catalog';

export const USER_TOKEN_COOKIE = 'zsp_access_token';
export const ADMIN_SESSION_COOKIE = 'zsp_admin_session';

const ADMIN_SESSION_TTL_SEC = 7 * 24 * 3600; // 7 天

export function getConfiguredAdminPassword(): string | null {
  loadEnv();
  const pwd = process.env.ADMIN_PASSWORD || process.env.COZE_ADMIN_PASSWORD || '';
  return pwd.trim() || null;
}

function getSigningSecret(): string {
  loadEnv();
  return (
    process.env.ADMIN_PASSWORD ||
    process.env.COZE_ADMIN_PASSWORD ||
    process.env.COZE_SUPABASE_ANON_KEY ||
    'zsp-dev-fallback-secret'
  );
}

function getAdminEmailAllowlist(): Set<string> {
  loadEnv();
  const raw = process.env.ADMIN_EMAILS || process.env.COZE_ADMIN_EMAILS || '';
  return new Set(
    raw
      .split(/[,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function createAdminSessionToken(): string {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_SESSION_TTL_SEC;
  const payload = `admin:${exp}`;
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

export function verifyAdminSessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const [role, expStr] = payload.split(':');
  if (role !== 'admin') return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('hex');

  if (sig.length !== expected.length || !/^[0-9a-f]+$/i.test(sig)) {
    return false;
  }

  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

export function isAdminCookieValid(request: NextRequest): boolean {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return verifyAdminSessionToken(token);
}

export function setCookieSecureOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  };
}

export function attachAdminCookie(response: NextResponse): void {
  response.cookies.set(
    ADMIN_SESSION_COOKIE,
    createAdminSessionToken(),
    setCookieSecureOptions(ADMIN_SESSION_TTL_SEC)
  );
}

export function clearAdminCookie(response: NextResponse): void {
  response.cookies.set(ADMIN_SESSION_COOKIE, '', setCookieSecureOptions(0));
}

export function attachUserTokenCookie(response: NextResponse, accessToken: string): void {
  response.cookies.set(
    USER_TOKEN_COOKIE,
    accessToken,
    setCookieSecureOptions(30 * 24 * 3600)
  );
}

export function clearUserTokenCookie(response: NextResponse): void {
  response.cookies.set(USER_TOKEN_COOKIE, '', setCookieSecureOptions(0));
}

export function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string };
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    (typeof err.message === 'string' &&
      (err.message.includes('does not exist') ||
        err.message.includes('Could not find the table')))
  );
}

export async function getAuthenticatedUser(
  request: NextRequest
): Promise<UserProfileSummary | null> {
  const authHeader = request.headers.get('authorization');
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const token = bearer || request.cookies.get(USER_TOKEN_COOKIE)?.value;
  if (!token) return null;

  try {
    const supabase = getSupabaseClient(token);
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser(token);

    if (error || !user || !user.email) {
      return null;
    }

    const emailLower = user.email.toLowerCase();
    const allowlist = getAdminEmailAllowlist();
    const defaultRole: 'teacher' | 'admin' = allowlist.has(emailLower) ? 'admin' : 'teacher';

    // 查询或自动初始化 user_profiles（如果尚未建表则优雅降级）
    const { data: profile, error: profileErr } = await supabase
      .from('user_profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (profileErr && !isMissingTableError(profileErr)) {
      console.warn('Query user_profiles warning:', profileErr.message);
    }

    if (profile) {
      const role =
        allowlist.has(emailLower)
          ? 'admin'
          : ((profile.role as 'teacher' | 'editor' | 'admin') || 'teacher');
      return {
        id: user.id,
        email: user.email,
        displayName:
          profile.display_name ||
          (typeof user.user_metadata?.display_name === 'string'
            ? user.user_metadata.display_name
            : null),
        schoolName: profile.school_name || null,
        role,
        membershipPlan:
          (profile.membership_plan as 'free' | 'semester' | 'yearly') || 'free',
        membershipExpiresAt: profile.membership_expires_at || null,
        credits: typeof profile.credits === 'number' ? profile.credits : 0,
        freeOfflineQuota:
          typeof profile.free_offline_quota === 'number' ? profile.free_offline_quota : 0,
        isAdmin: role === 'admin' || role === 'editor',
      };
    }

    // 尝试自动建档（非阻断）
    if (!profileErr) {
      await supabase
        .from('user_profiles')
        .upsert(
          {
            id: user.id,
            email: user.email,
            display_name:
              typeof user.user_metadata?.display_name === 'string'
                ? user.user_metadata.display_name
                : user.email.split('@')[0],
            school_name:
              typeof user.user_metadata?.school_name === 'string'
                ? user.user_metadata.school_name
                : null,
            role: defaultRole,
            membership_plan: 'free',
            credits: 0,
            free_offline_quota: 0,
          },
          { onConflict: 'id' }
        )
        .then(() => undefined, () => undefined);
    }

    return {
      id: user.id,
      email: user.email,
      displayName:
        typeof user.user_metadata?.display_name === 'string'
          ? user.user_metadata.display_name
          : user.email.split('@')[0],
      schoolName:
        typeof user.user_metadata?.school_name === 'string'
          ? user.user_metadata.school_name
          : null,
      role: defaultRole,
      membershipPlan: 'free',
      membershipExpiresAt: null,
      credits: 0,
      freeOfflineQuota: 0,
      isAdmin: defaultRole === 'admin',
    };
  } catch (err) {
    console.error('getAuthenticatedUser error:', err);
    return null;
  }
}

export async function verifyAdminAccess(request: NextRequest): Promise<{
  allowed: boolean;
  actor: string;
}> {
  if (isAdminCookieValid(request)) {
    return { allowed: true, actor: 'team-passcode' };
  }
  const user = await getAuthenticatedUser(request);
  if (user?.isAdmin) {
    return { allowed: true, actor: user.email };
  }
  return { allowed: false, actor: '' };
}

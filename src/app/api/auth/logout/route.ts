/**
 * 退出登录（清除教师与管理会话 Cookie）
 * POST /api/auth/logout
 */
import { NextResponse } from 'next/server';
import { clearAdminCookie, clearUserTokenCookie } from '@/lib/server-auth';

export async function POST() {
  const response = NextResponse.json({ success: true });
  clearUserTokenCookie(response);
  clearAdminCookie(response);
  return response;
}

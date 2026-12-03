/**
 * 获取当前登录教师信息与管理权限状态
 * GET /api/auth/me
 */
import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  getConfiguredAdminPassword,
  isAdminCookieValid,
} from '@/lib/server-auth';

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  const adminByCookie = isAdminCookieValid(request);
  const isAdmin = Boolean(user?.isAdmin || adminByCookie);

  return NextResponse.json({
    success: true,
    user,
    isAdmin,
    adminByCookie,
    adminPasscodeConfigured: Boolean(getConfiguredAdminPassword()),
  });
}

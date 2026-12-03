/**
 * 研究团队管理口令登录 / 登出 API
 * POST /api/admin/auth   { password: string }
 * DELETE /api/admin/auth
 */
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  attachAdminCookie,
  clearAdminCookie,
  getConfiguredAdminPassword,
} from '@/lib/server-auth';

export async function POST(request: NextRequest) {
  try {
    const configured = getConfiguredAdminPassword();
    if (!configured) {
      return NextResponse.json(
        {
          success: false,
          error:
            '服务端尚未配置管理口令环境变量（ADMIN_PASSWORD），请在扣子/部署环境变量中设置 ADMIN_PASSWORD（或设置 ADMIN_EMAILS 后使用邮箱登录）',
        },
        { status: 503 }
      );
    }

    const body = await request.json();
    const input = typeof body.password === 'string' ? body.password.trim() : '';
    if (!input) {
      return NextResponse.json({ success: false, error: '请输入管理口令' }, { status: 400 });
    }

    const a = crypto.createHash('sha256').update(input).digest();
    const b = crypto.createHash('sha256').update(configured).digest();
    if (!crypto.timingSafeEqual(a, b)) {
      return NextResponse.json({ success: false, error: '管理口令错误' }, { status: 401 });
    }

    const res = NextResponse.json({ success: true });
    attachAdminCookie(res);
    return res;
  } catch (error) {
    console.error('Admin auth error:', error);
    return NextResponse.json({ success: false, error: '鉴权失败' }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ success: true });
  clearAdminCookie(res);
  return res;
}

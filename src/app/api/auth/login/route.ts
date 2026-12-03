/**
 * 教师邮箱登录 API（服务端代理 Supabase Auth，兼容无 NEXT_PUBLIC 环境变量场景）
 * POST /api/auth/login
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { attachUserTokenCookie, getAuthenticatedUser } from '@/lib/server-auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !email.includes('@')) {
      return NextResponse.json({ success: false, error: '请输入有效的邮箱地址' }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ success: false, error: '密码长度至少 6 位' }, { status: 400 });
    }

    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.session?.access_token) {
      const msg = error?.message || '邮箱或密码错误';
      const friendly = msg.toLowerCase().includes('email not confirmed')
        ? '该邮箱尚未完成验证，请先到邮箱点击验证链接后再登录'
        : msg.toLowerCase().includes('invalid login credentials')
          ? '邮箱或密码不正确，请检查后重试'
          : msg;
      return NextResponse.json({ success: false, error: friendly }, { status: 401 });
    }

    const res = NextResponse.json({ success: true });
    attachUserTokenCookie(res, data.session.access_token);

    // 同步读取/初始化档案返回给前端
    const fakeReq = new Request(request.url, {
      headers: { Authorization: `Bearer ${data.session.access_token}` },
    });
    const profile = await getAuthenticatedUser(fakeReq as unknown as NextRequest);

    const finalRes = NextResponse.json({
      success: true,
      user: profile || {
        id: data.user.id,
        email: data.user.email || email,
        displayName: email.split('@')[0],
        role: 'teacher',
        membershipPlan: 'free',
        credits: 0,
        freeOfflineQuota: 0,
        isAdmin: false,
      },
    });
    attachUserTokenCookie(finalRes, data.session.access_token);
    return finalRes;
  } catch (error) {
    console.error('Auth login error:', error);
    return NextResponse.json(
      { success: false, error: '登录服务暂不可用，请检查 Supabase 认证配置' },
      { status: 500 }
    );
  }
}

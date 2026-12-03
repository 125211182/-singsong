/**
 * 教师邮箱注册 API
 * POST /api/auth/register
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { attachUserTokenCookie } from '@/lib/server-auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName =
      typeof body.displayName === 'string' ? body.displayName.trim() : email.split('@')[0];
    const schoolName = typeof body.schoolName === 'string' ? body.schoolName.trim() : '';

    if (!email || !email.includes('@')) {
      return NextResponse.json({ success: false, error: '请输入有效的邮箱地址' }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ success: false, error: '密码长度至少 6 位' }, { status: 400 });
    }

    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: displayName,
          school_name: schoolName || null,
        },
      },
    });

    if (error) {
      const msg = error.message.toLowerCase().includes('already registered')
        ? '该邮箱已注册，请直接登录'
        : error.message;
      return NextResponse.json({ success: false, error: msg }, { status: 400 });
    }

    // 如果项目开启了免确认直接返回 session，立刻登录；否则提示查收验证邮件
    const hasSession = Boolean(data.session?.access_token);
    if (data.user) {
      // 尽量写入 user_profiles（未建表也不阻断）
      const client = hasSession && data.session ? getSupabaseClient(data.session.access_token) : supabase;
      await client
        .from('user_profiles')
        .upsert(
          {
            id: data.user.id,
            email,
            display_name: displayName || email.split('@')[0],
            school_name: schoolName || null,
            role: 'teacher',
            membership_plan: 'free',
            credits: 0,
            free_offline_quota: 0,
          },
          { onConflict: 'id' }
        )
        .then(() => undefined, () => undefined);
    }

    const response = NextResponse.json({
      success: true,
      needsEmailConfirmation: !hasSession,
      message: hasSession
        ? '注册成功，已自动登录'
        : '注册成功！请前往邮箱查收验证邮件，完成验证后即可登录',
      user:
        hasSession && data.user
          ? {
              id: data.user.id,
              email,
              displayName: displayName || email.split('@')[0],
              schoolName: schoolName || null,
              role: 'teacher',
              membershipPlan: 'free',
              credits: 0,
              freeOfflineQuota: 0,
              isAdmin: false,
            }
          : null,
    });

    if (hasSession && data.session?.access_token) {
      attachUserTokenCookie(response, data.session.access_token);
    }
    return response;
  } catch (error) {
    console.error('Auth register error:', error);
    return NextResponse.json(
      { success: false, error: '注册失败，请稍后重试' },
      { status: 500 }
    );
  }
}

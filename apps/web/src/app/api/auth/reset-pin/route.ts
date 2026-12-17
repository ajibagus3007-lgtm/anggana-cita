import { NextResponse } from 'next/server';
import { BACKEND_URL, SESSION_COOKIE_NAME, verifyCsrfOrigin } from '@/lib/bff-auth';

export async function POST(request: Request) {
  const csrfErr = verifyCsrfOrigin(request);
  if (csrfErr) return csrfErr;

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });

  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/auth/reset-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return NextResponse.json(data, { status: res.status });

    const response = NextResponse.json({ user: data.user, expiresAt: data.expiresAt }, { status: 200 });
    response.cookies.set(SESSION_COOKIE_NAME, data.token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 24 * 3600,
    });
    return response;
  } catch {
    return NextResponse.json({ error: 'Backend tidak terjangkau.' }, { status: 503 });
  }
}

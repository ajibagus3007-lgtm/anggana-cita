import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { BACKEND_URL, SESSION_COOKIE_NAME, verifyCsrfOrigin } from '@/lib/bff-auth';

export async function POST(request: Request) {
  const csrfErr = verifyCsrfOrigin(request);
  if (csrfErr) return csrfErr;

  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (raw) {
    await fetch(`${BACKEND_URL}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer sess:${raw}` },
    }).catch(() => {});
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.delete(SESSION_COOKIE_NAME);
  return response;
}

import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

export const SESSION_COOKIE_NAME = 'anggana_session';
export const BACKEND_URL = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:3000';

const DEFAULT_ALLOWED_HOSTS = ['127.0.0.1', 'localhost'];

function getAllowedHosts(): Set<string> {
  const hosts = new Set(DEFAULT_ALLOWED_HOSTS);
  const raw = process.env.ALLOWED_WEB_ORIGINS || '';
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const asUrl = trimmed.includes('://') ? new URL(trimmed) : new URL(`http://${trimmed}`);
      if (asUrl.hostname) hosts.add(asUrl.hostname);
    } catch {
      // Ignore malformed entry
    }
  }
  return hosts;
}

export function verifyCsrfOrigin(request: Request): NextResponse | null {
  const method = request.method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return null;

  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const checkUrl = origin || referer;

  if (checkUrl) {
    try {
      const parsed = new URL(checkUrl);
      const allowedHosts = getAllowedHosts();
      if (!allowedHosts.has(parsed.hostname)) {
        return NextResponse.json(
          { code: 'CSRF_REJECTED', error: 'Cross-origin request blocked.' },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        { code: 'CSRF_REJECTED', error: 'Invalid origin header.' },
        { status: 403 }
      );
    }
  }
  return null;
}

export async function getSessionBearer(request?: Request): Promise<{ bearer: string } | { errorResponse: NextResponse }> {
  if (request) {
    const csrfErr = verifyCsrfOrigin(request);
    if (csrfErr) return { errorResponse: csrfErr };
  }

  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw || raw.length < 16) {
    return {
      errorResponse: NextResponse.json(
        { code: 'UNAUTHORIZED', error: 'Sesi login diperlukan.' },
        { status: 401 }
      ),
    };
  }
  return { bearer: `sess:${raw}` };
}

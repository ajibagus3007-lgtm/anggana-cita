import { NextResponse } from 'next/server';
import { BACKEND_URL } from '@/lib/bff-auth';

export async function GET() {
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/auth/status`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({ initialized: false }));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend tidak terjangkau.' }, { status: 503 });
  }
}

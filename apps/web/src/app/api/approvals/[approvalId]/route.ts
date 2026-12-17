import { NextResponse } from 'next/server';
import { BACKEND_URL, getSessionBearer } from '@/lib/bff-auth';

export async function GET(
  request: Request,
  context: { params: Promise<{ approvalId: string }> }
) {
  const auth = await getSessionBearer(request);
  if ('errorResponse' in auth) return auth.errorResponse;
  const { approvalId } = await context.params;
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/approvals/${approvalId}`, {
      headers: { Authorization: `Bearer ${auth.bearer}` },
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend tidak terjangkau.' }, { status: 503 });
  }
}

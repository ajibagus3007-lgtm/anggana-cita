import { NextResponse } from 'next/server';
import { BACKEND_URL, getSessionBearer } from '@/lib/bff-auth';

export async function POST(
  request: Request,
  context: { params: Promise<{ executionId: string }> }
) {
  const auth = await getSessionBearer(request);
  if ('errorResponse' in auth) return auth.errorResponse;
  const { executionId } = await context.params;
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/automations/executions/${executionId}/retry`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.bearer}` },
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend tidak terjangkau.' }, { status: 503 });
  }
}

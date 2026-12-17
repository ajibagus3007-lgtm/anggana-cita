import { NextResponse } from 'next/server';
import { BACKEND_URL, getSessionBearer } from '@/lib/bff-auth';

export async function POST(
  request: Request,
  context: { params: Promise<{ workflowId: string }> }
) {
  const auth = await getSessionBearer(request);
  if ('errorResponse' in auth) return auth.errorResponse;
  const { workflowId } = await context.params;
  const body = await request.json().catch(() => ({}));
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/automations/workflows/${workflowId}/trigger`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.bearer}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend tidak terjangkau.' }, { status: 503 });
  }
}

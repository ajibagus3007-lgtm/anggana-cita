import { NextResponse } from 'next/server';
import { BACKEND_URL, getSessionBearer } from '@/lib/bff-auth';

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await getSessionBearer(request);
  if ('errorResponse' in auth) return auth.errorResponse;
  const { projectId } = await context.params;
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/projects/${encodeURIComponent(projectId)}/archive`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.bearer}` },
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend tidak terjangkau.' }, { status: 503 });
  }
}

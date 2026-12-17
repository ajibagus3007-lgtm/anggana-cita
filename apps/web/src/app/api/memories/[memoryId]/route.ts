import { NextResponse } from 'next/server';
import { BACKEND_URL, getSessionBearer } from '@/lib/bff-auth';

export async function GET(
  request: Request,
  context: { params: Promise<{ memoryId: string }> }
) {
  const auth = await getSessionBearer(request);
  if ('errorResponse' in auth) return auth.errorResponse;
  const { memoryId } = await context.params;
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/memories/${memoryId}`, {
      headers: { Authorization: `Bearer ${auth.bearer}` },
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend tidak terjangkau.' }, { status: 503 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ memoryId: string }> }
) {
  const auth = await getSessionBearer(request);
  if ('errorResponse' in auth) return auth.errorResponse;
  const { memoryId } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/memories/${memoryId}`, {
      method: 'PATCH',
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

export async function DELETE(
  request: Request,
  context: { params: Promise<{ memoryId: string }> }
) {
  const auth = await getSessionBearer(request);
  if ('errorResponse' in auth) return auth.errorResponse;
  const { memoryId } = await context.params;
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/memories/${memoryId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${auth.bearer}` },
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend tidak terjangkau.' }, { status: 503 });
  }
}

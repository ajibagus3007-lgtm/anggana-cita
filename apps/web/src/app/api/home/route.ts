import { NextResponse } from 'next/server';
import { BACKEND_URL, getSessionBearer } from '@/lib/bff-auth';

async function fetchBackendJson(path: string, bearer: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${BACKEND_URL}${path}`, {
      headers: { Authorization: `Bearer ${bearer}` },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, data: null };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, data: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: Request) {
  const auth = await getSessionBearer(request);
  if ('errorResponse' in auth) return auth.errorResponse;
  const [summaryRes, tasksRes, projectsRes, projectMemRes, systemRes, briefingRes, workflowsRes] = await Promise.all([
    fetchBackendJson('/api/v1/dashboard/summary', auth.bearer),
    fetchBackendJson('/api/v1/tasks', auth.bearer),
    fetchBackendJson('/api/v1/projects?status=active', auth.bearer),
    fetchBackendJson('/api/v1/memories?category=Projects', auth.bearer),
    fetchBackendJson('/api/v1/system/status', auth.bearer),
    fetchBackendJson('/api/v1/briefing', auth.bearer),
    fetchBackendJson('/api/v1/automations/workflows', auth.bearer),
  ]);

  const backendReachable = summaryRes.ok || systemRes.ok;

  return NextResponse.json({
    backendReachable,
    summary: summaryRes.data ?? {
      date: new Date().toISOString().slice(0, 10),
      timezone: 'Asia/Jakarta',
      topTasks: [],
      pendingApprovals: 0,
      systemStatus: 'unavailable',
      nextDeadline: null,
    },
    tasks: tasksRes.data?.data ?? [],
    projects: projectsRes.data?.data ?? [],
    projectMemories: projectMemRes.data?.data ?? [],
    briefing: briefingRes.data ?? null,
    workflows: workflowsRes.data?.data ?? [],
    system: systemRes.data ?? {
      checkedAt: new Date().toISOString(),
      components: {
        backend: { status: 'unavailable' },
        gemini: { status: 'unavailable' },
        telegramPoller: { status: 'unavailable', pendingQueue: null },
        n8n: { status: 'unavailable' },
      },
    },
  });
}

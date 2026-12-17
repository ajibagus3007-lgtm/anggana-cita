'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  Bot,
  CheckSquare,
  FolderKanban,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/Button';
import { LoadingState, ErrorState } from '@/components/ui/StateViews';

interface TaskItem {
  id: string;
  title: string;
  status: string;
  priority: string;
  dueAt: string | null;
}

interface ProjectItem {
  id: string;
  name: string;
  status: string;
  targetDate: string | null;
  progress?: {
    totalTasks: number;
    doneTasks: number;
    percentage: number | null;
    hasTasks: boolean;
  };
}

interface ProjectMemoryItem {
  id: string;
  key: string;
  value: string;
  status: string;
}

interface ComponentHealth {
  status: string;
  pendingQueue?: number | null;
  routingMode?: string;
}

interface HomePayload {
  backendReachable: boolean;
  summary: {
    date: string;
    timezone: string;
    topTasks: TaskItem[];
    pendingApprovals: number;
    systemStatus: string;
    nextDeadline: string | null;
  };
  tasks: TaskItem[];
  projects: ProjectItem[];
  projectMemories: ProjectMemoryItem[];
  briefing?: {
    date: string;
    agendaToday: { id: string; title: string; startAt: string }[];
    overdueTasks: { id: string }[];
  } | null;
  workflows?: { id: string; name: string; enabled: boolean }[];
  system: {
    checkedAt: string;
    components: {
      backend: ComponentHealth;
      gemini: ComponentHealth;
      telegramPoller: ComponentHealth;
      n8n: ComponentHealth;
    };
  };
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  meta?: string;
}

function mapHealthTone(status: string): StatusTone {
  if (status === 'healthy') return 'success';
  if (status === 'degraded') return 'warning';
  if (status === 'offline') return 'danger';
  return 'neutral';
}

function getJakartaGreetingAndDate(now: Date) {
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    hour: 'numeric',
    hour12: false,
  }).format(now);
  const hour = Number(hourStr);
  const greeting =
    hour < 11
      ? 'Selamat pagi'
      : hour < 15
      ? 'Selamat siang'
      : hour < 18
      ? 'Selamat sore'
      : 'Selamat malam';

  const formattedDate = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);

  return { greeting, formattedDate };
}

export function HomeDashboard() {
  const [data, setData] = useState<HomePayload | null>(null);
  const [renderedAtMs, setRenderedAtMs] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatHistory, setChatHistory] = useState<ChatTurn[]>([]);

  const loadHome = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/home', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Gagal memuat ringkasan (${res.status})`);
      }
      const json: HomePayload = await res.json();
      setData(json);
      setRenderedAtMs(Date.now());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Gagal menghubungi server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/home', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Gagal memuat ringkasan (${res.status})`);
        return (await res.json()) as HomePayload;
      })
      .then((json) => {
        if (!active) return;
        setData(json);
        setRenderedAtMs(Date.now());
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Gagal menghubungi server.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const { greeting, formattedDate } = useMemo(
    () => getJakartaGreetingAndDate(new Date(renderedAtMs)),
    [renderedAtMs]
  );

  const taskStats = useMemo(() => {
    const tasks = data?.tasks ?? [];
    let upcoming = 0;
    let overdue = 0;
    for (const t of tasks) {
      if (t.status === 'done' || t.status === 'cancelled' || !t.dueAt) continue;
      const dueMs = new Date(t.dueAt).getTime();
      if (dueMs < renderedAtMs) overdue += 1;
      else upcoming += 1;
    }
    return { total: tasks.length, upcoming, overdue };
  }, [data, renderedAtMs]);

  async function handleQuickChat(e: FormEvent) {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || chatSending) return;

    setChatSending(true);
    setChatError(null);
    const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', text: trimmed };
    setChatHistory((prev) => [...prev, userTurn]);
    setChatInput('');

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal mengirim pesan.');
      }
      setChatHistory((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: json.reply || '(Tidak ada balasan)',
          meta: json.mode ? `mode: ${json.mode}` : undefined,
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Gangguan koneksi chat.');
    } finally {
      setChatSending(false);
    }
  }

  if (loading && !data) {
    return <LoadingState message="Memuat ringkasan Home Anggana Cita..." />;
  }

  if (loadError && !data) {
    return (
      <ErrorState
        title="Ringkasan Home gagal dimuat"
        description={loadError}
        action={
          <Button variant="primary" size="sm" onClick={() => void loadHome()}>
            Muat ulang
          </Button>
        }
      />
    );
  }

  const topTasks = data?.summary.topTasks ?? [];
  const pendingApprovals = data?.summary.pendingApprovals ?? 0;
  const projects = data?.projects ?? [];
  const projectMemories = data?.projectMemories ?? [];
  const sys = data?.system.components;

  const dailyFocus =
    topTasks.length > 0
      ? `Fokus utama: ${topTasks[0].title}`
      : 'Belum ada task prioritas aktif. Gunakan Quick Chat @aji atau buka Projects untuk menetapkan fokus.';

  return (
    <div className="space-y-6">
      {/* 1. Personal Overview (Editorial clarity, warm pastel accent) */}
      <Card>
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-[var(--radius-pill)] bg-[#FFF0E4] text-[#9E5619] text-xs font-medium">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{formattedDate} • Asia/Jakarta (WIB)</span>
            </div>
            <h2 className="text-xl md:text-2xl font-bold text-[var(--color-text-primary)]">
              {greeting}, Anggana siap membantu.
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)] max-w-2xl">
              {dailyFocus}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <StatusBadge
              tone={data?.backendReachable ? 'success' : 'warning'}
              label={data?.backendReachable ? 'Backend Terhubung' : 'Backend Tidak Terjangkau'}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadHome()}
              loading={loading}
              aria-label="Segarkan data Home"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Segarkan</span>
            </Button>
          </div>
        </div>
      </Card>

      {/* Main Grid: My Tasks, Active Projects, Approval Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {/* 2. My Tasks */}
        <Card>
          <CardHeader
            title="My Tasks"
            subtitle={`Upcoming: ${taskStats.upcoming} • Overdue: ${taskStats.overdue}`}
            action={<StatusBadge tone={taskStats.overdue > 0 ? 'warning' : 'neutral'} label={`${topTasks.length} / 3`} />}
          />
          {topTasks.length === 0 ? (
            <div className="pt-2 border-t border-[var(--color-border)] text-sm text-[var(--color-text-secondary)]">
              <div className="flex items-center gap-2 font-medium text-[var(--color-text-primary)] mb-1 pt-2">
                <CheckSquare className="h-4 w-4 text-[var(--color-brand)]" aria-hidden="true" />
                <span>Belum ada task aktif</span>
              </div>
              Data task masih kosong di store lokal saat ini. Task yang Anda buat nanti akan tampil di sini (maksimal 3 prioritas utama).
            </div>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {topTasks.map((t) => (
                <li
                  key={t.id}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                >
                  <span className="text-sm font-medium text-[var(--color-text-primary)] truncate">
                    {t.title}
                  </span>
                  <StatusBadge tone={t.priority === 'urgent' || t.priority === 'high' ? 'warning' : 'info'} label={t.priority} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* 3. Active Projects */}
        <Card>
          <CardHeader
            title="Active Projects"
            subtitle="Proyek & memori proyek aktif"
            action={
              <Link href="/projects" className="text-xs font-medium text-[var(--color-brand)] hover:underline inline-flex items-center gap-1 min-h-11 sm:min-h-8 px-1">
                <span>Detail</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            }
          />
          {projects.length === 0 && projectMemories.length === 0 ? (
            <div className="pt-2 border-t border-[var(--color-border)] text-sm text-[var(--color-text-secondary)]">
              <div className="flex items-center gap-2 font-medium text-[var(--color-text-primary)] mb-1 pt-2">
                <FolderKanban className="h-4 w-4 text-[var(--color-brand)]" aria-hidden="true" />
                <span>Belum ada proyek aktif</span>
              </div>
              Tambahkan proyek melalui API atau Structured Memory kategori Projects.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {projects.slice(0, 3).map((p) => (
                <li
                  key={p.id}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                >
                  <Link
                    href={`/projects/${p.id}`}
                    className="min-w-0 flex-1 group"
                  >
                    <p className="text-sm font-medium text-[var(--color-text-primary)] group-hover:text-[var(--color-brand)] truncate transition-colors">
                      {p.name}
                    </p>
                    <p className="text-xs text-[var(--color-text-secondary)]">
                      {p.progress?.hasTasks && p.progress.percentage !== null
                        ? `${p.progress.percentage}% (${p.progress.doneTasks}/${p.progress.totalTasks} task)`
                        : 'Belum ada task'}
                    </p>
                  </Link>
                  <StatusBadge tone="success" label={p.status} />
                </li>
              ))}
              {projects.length === 0 &&
                projectMemories.slice(0, 4).map((m) => (
                  <li
                    key={m.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--color-text-primary)] truncate">
                        {m.key}
                      </p>
                      <p className="text-xs text-[var(--color-text-secondary)] truncate">
                        {m.value}
                      </p>
                    </div>
                    <StatusBadge tone="info" label="memory" />
                  </li>
                ))}
            </ul>
          )}
        </Card>

        {/* 4. Approval Summary */}
        <Card className="md:col-span-2 lg:col-span-1">
          <CardHeader
            title="Approval Summary"
            subtitle="Persetujuan berbasis risiko"
            action={
              <StatusBadge
                tone={pendingApprovals > 0 ? 'warning' : 'success'}
                label={`${pendingApprovals} pending`}
              />
            }
          />
          <div className="pt-3 border-t border-[var(--color-border)] space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium text-[var(--color-text-primary)]">
              <ShieldCheck className="h-4 w-4 text-[var(--color-brand)] shrink-0" aria-hidden="true" />
              <span className="tabular-nums">
                {pendingApprovals === 0
                  ? 'Tidak ada tindakan yang menunggu approval.'
                  : `${pendingApprovals} item menunggu keputusan Anda.`}
              </span>
            </div>
            <Link href="/inbox" className="inline-block">
              <Button variant="secondary" size="sm">
                <span>Buka Inbox &amp; Approval</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </Link>
          </div>
        </Card>
      </div>

      {/* Bottom Grid: 5. Anggana Quick Chat & 6. System Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Anggana Quick Chat"
            subtitle="Terhubung ke backend AI router & Structured Memory (tanpa tool otomatis)"
            action={<StatusBadge tone="info" label="@aji" />}
          />

          <div className="space-y-3">
            {chatHistory.length === 0 ? (
              <div className="rounded-[var(--radius-small)] bg-[var(--color-background)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">
                Coba ketik <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-[var(--color-surface)] border border-[var(--color-border)]">@aji ping</code>,{' '}
                <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-[var(--color-surface)] border border-[var(--color-border)]">@aji projects</code>, atau ajukan pertanyaan bebas ke Anggana.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto overscroll-contain pr-1">
                {chatHistory.map((turn) => (
                  <div
                    key={turn.id}
                    className={`rounded-[var(--radius-small)] px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                      turn.role === 'user'
                        ? 'bg-[var(--color-surface-soft)] text-[var(--color-text-primary)] ml-6'
                        : 'bg-[var(--color-background)] text-[var(--color-text-primary)] mr-6'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1 text-xs text-[var(--color-text-secondary)]">
                      <span className="font-medium inline-flex items-center gap-1">
                        {turn.role === 'assistant' && <Bot className="h-3.5 w-3.5 text-[var(--color-brand)]" aria-hidden="true" />}
                        {turn.role === 'user' ? 'Anda' : 'Anggana'}
                      </span>
                      {turn.meta && <span className="font-mono">{turn.meta}</span>}
                    </div>
                    <p>{turn.text}</p>
                  </div>
                ))}
              </div>
            )}

            {chatError && (
              <p className="text-xs text-[var(--color-danger)] font-medium" role="alert">
                {chatError}
              </p>
            )}

            <form onSubmit={handleQuickChat} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Tanya Anggana atau ketik @aji status..."
                aria-label="Pesan ke Anggana"
                className="w-full sm:flex-1 min-w-0 min-h-11 h-11 shrink-0 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
              />
              <Button type="submit" variant="primary" size="md" loading={chatSending} className="shrink-0">
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>Kirim</span>
              </Button>
            </form>
          </div>
        </Card>

        {/* 6. System Health */}
        <Card>
          <CardHeader
            title="System Health"
            subtitle="Status aktual komponen lokal"
            action={<Activity className="h-4 w-4 text-[var(--color-brand)]" aria-hidden="true" />}
          />
          <ul className="divide-y divide-[var(--color-border)] text-sm">
            <li className="flex items-center justify-between gap-2 py-2.5 first:pt-0">
              <span className="font-medium">Backend API</span>
              <StatusBadge tone={mapHealthTone(sys?.backend.status ?? 'unavailable')} label={sys?.backend.status ?? 'unavailable'} />
            </li>
            <li className="flex items-center justify-between gap-2 py-2.5">
              <span className="font-medium">Gemini Provider</span>
              <StatusBadge tone={mapHealthTone(sys?.gemini.status ?? 'unavailable')} label={sys?.gemini.status ?? 'unavailable'} />
            </li>
            <li className="flex items-center justify-between gap-2 py-2.5">
              <Link href="/calendar" className="font-medium hover:text-[var(--color-brand)] transition-colors">
                Agenda Hari Ini
              </Link>
              <StatusBadge
                tone={(data?.briefing?.agendaToday?.length ?? 0) > 0 ? 'info' : 'neutral'}
                label={`${data?.briefing?.agendaToday?.length ?? 0} agenda`}
              />
            </li>
            <li className="flex items-center justify-between gap-2 py-2.5">
              <Link href="/automation" className="font-medium hover:text-[var(--color-brand)] transition-colors">
                Automation Hub
              </Link>
              <StatusBadge
                tone="info"
                label={`${(data?.workflows ?? []).filter((w) => w.enabled).length}/${data?.workflows?.length ?? 0} aktif`}
              />
            </li>
            <li className="flex items-center justify-between gap-2 py-2.5">
              <span className="font-medium">Telegram Poller</span>
              <StatusBadge tone={mapHealthTone(sys?.telegramPoller.status ?? 'unavailable')} label={sys?.telegramPoller.status ?? 'unavailable'} />
            </li>
            <li className="flex items-center justify-between gap-2 py-2.5 last:pb-0">
              <span className="font-medium">n8n Local</span>
              <StatusBadge tone={mapHealthTone(sys?.n8n.status ?? 'unavailable')} label={sys?.n8n.status ?? 'unavailable'} />
            </li>
          </ul>
          <p className="text-xs text-[var(--color-text-secondary)] mt-3">
            Status menampilkan <code className="font-mono">unavailable</code> bila komponen belum dapat diverifikasi.
          </p>
        </Card>
      </div>
    </div>
  );
}

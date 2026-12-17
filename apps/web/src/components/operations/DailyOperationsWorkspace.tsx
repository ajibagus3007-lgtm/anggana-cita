'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  CalendarDays,
  Clock,
  Edit3,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';

interface CalendarEvent {
  id: string;
  title: string;
  description: string | null;
  startAt: string;
  endAt: string;
  timezone: string;
  allDay: boolean;
  source: string;
}

interface ReminderItem {
  id: string;
  title: string;
  message: string | null;
  remindAt: string;
  recurrence: 'none' | 'daily' | 'weekly';
  status: 'scheduled' | 'sent' | 'snoozed' | 'dismissed' | 'failed';
  attemptCount: number;
  maxAttempts: number;
}

interface BriefingPayload {
  date: string;
  timezone: string;
  generatedAt: string;
  agendaToday: CalendarEvent[];
  topPriorities: { id: string; title: string; priority: string; dueAt: string | null }[];
  overdueTasks: { id: string; title: string; priority: string }[];
  upcomingDeadlines: { id: string; title: string; dueAt: string }[];
  projectMilestones: { id: string; title: string; projectName: string; dueAt: string | null }[];
  pendingApprovals: number;
  systemWarnings: { component: string; status: string }[];
  dataSources: Record<string, string>;
}

function formatWibDateTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d) + ' WIB';
}

function mapReminderTone(status: string): StatusTone {
  if (status === 'sent') return 'success';
  if (status === 'failed') return 'danger';
  if (status === 'snoozed') return 'warning';
  if (status === 'scheduled') return 'info';
  return 'neutral';
}

export function DailyOperationsWorkspace() {
  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [briefing, setBriefing] = useState<BriefingPayload | null>(null);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [googleStatus, setGoogleStatus] = useState<{ status: string; note: string } | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [briefNotice, setBriefNotice] = useState<string | null>(null);
  const [sendingBrief, setSendingBrief] = useState(false);

  // Event form
  const [eventFormOpen, setEventFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [evTitle, setEvTitle] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evDate, setEvDate] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()));
  const [evStartTime, setEvStartTime] = useState('09:00');
  const [evEndTime, setEvEndTime] = useState('10:00');
  const [evSubmitting, setEvSubmitting] = useState(false);
  const [evError, setEvError] = useState<string | null>(null);

  // Reminder form
  const [remTitle, setRemTitle] = useState('');
  const [remDateTime, setRemDateTime] = useState('');
  const [remRecurrence, setRemRecurrence] = useState<'none' | 'daily' | 'weekly'>('none');
  const [remSubmitting, setRemSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    const [bRes, eRes, rRes, gRes] = await Promise.all([
      fetch('/api/briefing', { cache: 'no-store' }),
      fetch('/api/calendar/events', { cache: 'no-store' }),
      fetch('/api/reminders', { cache: 'no-store' }),
      fetch('/api/calendar/google-status', { cache: 'no-store' }),
    ]);
    if (!bRes.ok || !eRes.ok || !rRes.ok) throw new Error('Gagal memuat data Daily Operations.');
    setBriefing(await bRes.json());
    setEvents((await eRes.json()).data || []);
    setReminders((await rRes.json()).data || []);
    if (gRes.ok) setGoogleStatus(await gRes.json());
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => loadAll())
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat operasional harian.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const filteredEvents = useMemo(() => {
    if (!briefing) return events;
    const baseDate = new Date(`${briefing.date}T00:00:00+07:00`).getTime();
    const spanDays = viewMode === 'daily' ? 1 : viewMode === 'weekly' ? 7 : 31;
    const endLimit = baseDate + spanDays * 86_400_000;
    return events.filter((ev) => {
      const t = new Date(ev.startAt).getTime();
      return t >= baseDate && t <= endLimit;
    });
  }, [events, briefing, viewMode]);

  async function handleRefreshBriefing() {
    setBriefNotice(null);
    await loadAll();
    setBriefNotice('Briefing diperbarui dari SQLite & health check live.');
  }

  async function handleSendBriefingTelegram() {
    setSendingBrief(true);
    setBriefNotice(null);
    try {
      const res = await fetch('/api/briefing/telegram', { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || json.message || 'Gagal mengirim ke Telegram.');
      setBriefNotice('Daily Briefing berhasil dikirim ke Telegram.');
    } catch (err) {
      setBriefNotice(err instanceof Error ? err.message : 'Gagal mengirim briefing.');
    } finally {
      setSendingBrief(false);
    }
  }

  function openCreateEvent() {
    setEditingEvent(null);
    setEvTitle('');
    setEvDesc('');
    setEvError(null);
    setEventFormOpen(true);
  }

  function openEditEvent(ev: CalendarEvent) {
    setEditingEvent(ev);
    setEvTitle(ev.title);
    setEvDesc(ev.description || '');
    const dWib = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(ev.startAt));
    const sWib = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ev.startAt));
    const eWib = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ev.endAt));
    setEvDate(dWib);
    setEvStartTime(sWib);
    setEvEndTime(eWib);
    setEvError(null);
    setEventFormOpen(true);
  }

  async function handleSaveEvent(e: FormEvent) {
    e.preventDefault();
    if (!evTitle.trim()) {
      setEvError('Judul agenda wajib diisi.');
      return;
    }
    setEvSubmitting(true);
    setEvError(null);
    const startAt = new Date(`${evDate}T${evStartTime}:00+07:00`).toISOString();
    const endAt = new Date(`${evDate}T${evEndTime}:00+07:00`).toISOString();
    try {
      const url = editingEvent ? `/api/calendar/events/${editingEvent.id}` : '/api/calendar/events';
      const method = editingEvent ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(!editingEvent ? { 'Idempotency-Key': `web-cal-${Date.now()}` } : {}),
        },
        body: JSON.stringify({
          title: evTitle.trim(),
          description: evDesc.trim() || null,
          startAt,
          endAt,
          timezone: 'Asia/Jakarta',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Gagal menyimpan agenda.');
      setEventFormOpen(false);
      await loadAll();
    } catch (err) {
      setEvError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setEvSubmitting(false);
    }
  }

  async function handleDeleteEvent(id: string) {
    const res = await fetch(`/api/calendar/events/${id}`, { method: 'DELETE' });
    if (res.ok) await loadAll();
  }

  async function handleCreateReminder(e: FormEvent) {
    e.preventDefault();
    if (!remTitle.trim() || !remDateTime) return;
    setRemSubmitting(true);
    try {
      const remindAt = new Date(`${remDateTime}:00+07:00`).toISOString();
      const res = await fetch('/api/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: remTitle.trim(),
          remindAt,
          recurrence: remRecurrence,
          targetType: 'custom',
        }),
      });
      if (res.ok) {
        setRemTitle('');
        setRemDateTime('');
        await loadAll();
      }
    } finally {
      setRemSubmitting(false);
    }
  }

  async function handleSnooze(id: string) {
    const res = await fetch(`/api/reminders/${id}/snooze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes: 15 }),
    });
    if (res.ok) await loadAll();
  }

  async function handleDismiss(id: string) {
    const res = await fetch(`/api/reminders/${id}/dismiss`, { method: 'POST' });
    if (res.ok) await loadAll();
  }

  if (error) {
    return (
      <ErrorState
        description={error}
        action={<Button size="sm" variant="secondary" onClick={() => loadAll()}>Coba Lagi</Button>}
      />
    );
  }
  if (loading) return <LoadingState message="Memuat Calendar, Daily Briefing, & Reminders..." />;

  return (
    <div className="space-y-6">
      {/* Header & Google Calendar Status */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-bold text-[var(--color-text-primary)]">
              Daily Operations, Calendar &amp; Briefing
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">
              Zona waktu Asia/Jakarta • Sumber data lokal SQLite terpadu.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              tone={googleStatus?.status === 'connected' ? 'success' : 'warning'}
              label={`Google Calendar: ${googleStatus?.status || 'disconnected'}`}
            />
            <Button variant="primary" size="md" onClick={openCreateEvent}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Agenda Baru</span>
            </Button>
          </div>
        </div>
        {googleStatus?.note && (
          <p className="mt-3 pt-3 border-t border-[var(--color-border)] text-xs text-[var(--color-text-secondary)]">
            {googleStatus.note}
          </p>
        )}
      </Card>

      {/* Daily Briefing */}
      {briefing && (
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[var(--color-text-primary)]">
                Daily Briefing — {briefing.date} WIB
              </h3>
              <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                Ringkasan faktual dari Task, Milestone, Agenda, Approval, dan System Health
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button size="sm" variant="secondary" onClick={handleRefreshBriefing}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Refresh</span>
              </Button>
              <Button size="sm" variant="primary" onClick={handleSendBriefingTelegram} disabled={sendingBrief}>
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{sendingBrief ? 'Mengirim...' : 'Kirim ke Telegram'}</span>
              </Button>
            </div>
          </div>
          {briefNotice && (
            <p role="status" className="mb-3 text-xs font-medium text-[var(--color-brand)]">{briefNotice}</p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-3.5 rounded-[var(--radius-small)] bg-[var(--color-surface-subtle)] border border-[var(--color-border)] space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">
                Prioritas Utama ({briefing.topPriorities.length}/3)
              </p>
              {briefing.topPriorities.length === 0 ? (
                <p className="text-xs text-[var(--color-text-secondary)]">Tidak ada task aktif.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {briefing.topPriorities.map((t) => (
                    <li key={t.id} className="truncate">• [{t.priority}] {t.title}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="p-3.5 rounded-[var(--radius-small)] bg-[var(--color-surface-subtle)] border border-[var(--color-border)] space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">
                Overdue &amp; Milestone
              </p>
              <p className="text-sm">Overdue tasks: <strong>{briefing.overdueTasks.length}</strong></p>
              <p className="text-sm">Pending approvals: <strong>{briefing.pendingApprovals}</strong></p>
              <p className="text-sm">Milestone aktif: <strong>{briefing.projectMilestones.length}</strong></p>
            </div>
            <div className="p-3.5 rounded-[var(--radius-small)] bg-[var(--color-surface-subtle)] border border-[var(--color-border)] space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">
                Peringatan &amp; Sumber Data
              </p>
              {briefing.systemWarnings.length === 0 ? (
                <p className="text-xs text-[var(--color-success)] font-medium">Tidak ada peringatan kritis.</p>
              ) : (
                <ul className="space-y-1 text-xs text-[var(--color-warning)]">
                  {briefing.systemWarnings.map((w) => (
                    <li key={w.component}>• {w.component}: {w.status}</li>
                  ))}
                </ul>
              )}
              <p className="text-[11px] text-[var(--color-text-secondary)]">
                Sumber: {briefing.dataSources.agenda}, {briefing.dataSources.tasksAndMilestones}.
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Event Form */}
      {eventFormOpen && (
        <Card>
          <CardHeader
            title={editingEvent ? 'Edit Agenda' : 'Buat Agenda Baru'}
            subtitle="Tersimpan di kalender SQLite lokal (WIB)"
            action={
              <button
                type="button"
                onClick={() => setEventFormOpen(false)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] hover:bg-[var(--color-surface-subtle)]"
                aria-label="Tutup form agenda"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            }
          />
          <form onSubmit={handleSaveEvent} className="space-y-4">
            <div>
              <label htmlFor="ev-title" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">Judul Agenda</label>
              <input
                id="ev-title"
                type="text"
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                placeholder="Contoh: Rekaman Podcast TOS"
                className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
              />
            </div>
            <div>
              <label htmlFor="ev-desc" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">Catatan</label>
              <input
                id="ev-desc"
                type="text"
                value={evDesc}
                onChange={(e) => setEvDesc(e.target.value)}
                placeholder="Lokasi / link / catatan singkat..."
                className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="ev-date" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">Tanggal (WIB)</label>
                <input id="ev-date" type="date" value={evDate} onChange={(e) => setEvDate(e.target.value)} className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm" />
              </div>
              <div>
                <label htmlFor="ev-start" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">Mulai (WIB)</label>
                <input id="ev-start" type="time" value={evStartTime} onChange={(e) => setEvStartTime(e.target.value)} className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm" />
              </div>
              <div>
                <label htmlFor="ev-end" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">Selesai (WIB)</label>
                <input id="ev-end" type="time" value={evEndTime} onChange={(e) => setEvEndTime(e.target.value)} className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm" />
              </div>
            </div>
            {evError && <p role="alert" className="text-xs text-[var(--color-danger)]">{evError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setEventFormOpen(false)}>Batal</Button>
              <Button type="submit" variant="primary" disabled={evSubmitting}>
                {evSubmitting ? 'Menyimpan...' : 'Simpan Agenda'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Calendar View + Reminders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card className="lg:col-span-7 space-y-4">
          <CardHeader
            title="Kalender & Agenda"
            subtitle={`Tampilan ${viewMode}`}
            action={
              <div className="flex gap-1.5">
                {(['daily', 'weekly', 'monthly'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setViewMode(m)}
                    className={`min-h-11 px-3 rounded-[var(--radius-small)] text-xs font-medium capitalize ${
                      viewMode === m
                        ? 'bg-[var(--color-brand)] text-white'
                        : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            }
          />
          {filteredEvents.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-6 w-6" aria-hidden="true" />}
              title={`Belum ada agenda (${viewMode})`}
              description="Tambahkan agenda baru atau cek tampilan weekly/monthly."
            />
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {filteredEvents.map((ev) => (
                <li key={ev.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-[var(--color-text-primary)]">{ev.title}</p>
                    <p className="text-xs text-[var(--color-text-secondary)] flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {formatWibDateTime(ev.startAt)}
                    </p>
                    {ev.description && <p className="text-xs text-[var(--color-text-secondary)]">{ev.description}</p>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button size="sm" variant="ghost" onClick={() => openEditEvent(ev)} aria-label="Edit agenda">
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleDeleteEvent(ev.id)} aria-label="Hapus agenda">
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-5 space-y-4">
          <CardHeader title="Reminder Engine" subtitle="Pengingat Telegram (Asia/Jakarta)" />
          <form onSubmit={handleCreateReminder} className="space-y-3 pb-4 border-b border-[var(--color-border)]">
            <input
              type="text"
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="Judul pengingat..."
              aria-label="Judul pengingat"
              className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="datetime-local"
                value={remDateTime}
                onChange={(e) => setRemDateTime(e.target.value)}
                aria-label="Waktu pengingat WIB"
                className="min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
              />
              <select
                value={remRecurrence}
                onChange={(e) => setRemRecurrence(e.target.value as 'none' | 'daily' | 'weekly')}
                aria-label="Pengulangan pengingat"
                className="min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
              >
                <option value="none">Sekali</option>
                <option value="daily">Harian</option>
                <option value="weekly">Mingguan</option>
              </select>
            </div>
            <Button type="submit" variant="secondary" size="md" disabled={remSubmitting || !remTitle.trim() || !remDateTime} className="w-full">
              <Bell className="h-4 w-4" aria-hidden="true" />
              <span>Jadwalkan Pengingat</span>
            </Button>
          </form>

          {reminders.length === 0 ? (
            <p className="text-xs text-[var(--color-text-secondary)] flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-[var(--color-brand)]" aria-hidden="true" />
              Belum ada pengingat terdaftar.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {reminders.map((r) => (
                <li key={r.id} className="py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium truncate">{r.title}</span>
                    <StatusBadge tone={mapReminderTone(r.status)} label={r.status} />
                  </div>
                  <p className="text-xs text-[var(--color-text-secondary)]">
                    {formatWibDateTime(r.remindAt)} • {r.recurrence}
                  </p>
                  {['scheduled', 'snoozed'].includes(r.status) && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => handleSnooze(r.id)}>Snooze 15m</Button>
                      <Button size="sm" variant="ghost" onClick={() => handleDismiss(r.id)}>Dismiss</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

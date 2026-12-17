'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Circle,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';

export interface TaskRecord {
  id: string;
  projectId: string | null;
  title: string;
  description: string | null;
  status: 'todo' | 'in_progress' | 'blocked' | 'done' | 'cancelled';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  dueAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function mapPriorityTone(priority: string): StatusTone {
  if (priority === 'urgent') return 'danger';
  if (priority === 'high') return 'warning';
  if (priority === 'medium') return 'info';
  return 'neutral';
}

function mapStatusTone(status: string): StatusTone {
  if (status === 'done') return 'success';
  if (status === 'blocked') return 'danger';
  if (status === 'in_progress') return 'info';
  return 'neutral';
}

function formatWibDate(iso: string | null) {
  if (!iso) return 'Tanpa deadline';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Tanpa deadline';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d) + ' WIB';
}

export function TasksWorkspace() {
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const limit = 10;

  const [renderedAtMs, setRenderedAtMs] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');

  // Create / Edit Form
  const [formOpen, setFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [priorityInput, setPriorityInput] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [dueDateInput, setDueDateInput] = useState('');
  const [projectIdInput, setProjectIdInput] = useState('');
  const [projectOptions, setProjectOptions] = useState<{ id: string; name: string }[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detail & Delete Confirmation
  const [selectedTask, setSelectedTask] = useState<TaskRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const buildQueryString = useCallback(
    (nextOffset: number) => {
      const p = new URLSearchParams();
      p.set('limit', String(limit));
      p.set('offset', String(nextOffset));
      if (searchInput.trim()) p.set('q', searchInput.trim());
      if (statusFilter) p.set('status', statusFilter);
      if (priorityFilter) p.set('priority', priorityFilter);
      return p.toString();
    },
    [searchInput, statusFilter, priorityFilter]
  );

  const refreshTasks = useCallback(
    async (targetOffset = offset) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/tasks?${buildQueryString(targetOffset)}`, {
          cache: 'no-store',
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || json.error || 'Gagal memuat task.');
        setTasks(json.data ?? []);
        setTotal(json.meta?.total ?? (json.data?.length ?? 0));
        setRenderedAtMs(Date.now());
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal menghubungi server.');
      } finally {
        setLoading(false);
      }
    },
    [buildQueryString, offset]
  );

  useEffect(() => {
    let active = true;
    const qs = buildQueryString(offset);
    fetch(`/api/tasks?${qs}`, { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || json.error || 'Gagal memuat task.');
        return json;
      })
      .then((json) => {
        if (!active) return;
        setTasks(json.data ?? []);
        setTotal(json.meta?.total ?? (json.data?.length ?? 0));
        setRenderedAtMs(Date.now());
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Gagal menghubungi server.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [buildQueryString, offset]);

  useEffect(() => {
    let active = true;
    fetch('/api/projects?limit=50', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.data) return;
        setProjectOptions(
          (json.data as { id: string; name: string }[]).map((p) => ({
            id: p.id,
            name: p.name,
          }))
        );
      })
      .catch(() => {
        // Non-fatal: task form still works without project options
      });
    return () => {
      active = false;
    };
  }, []);

  const overview = useMemo(() => {
    let activeCount = 0;
    let doneCount = 0;
    let overdueCount = 0;
    for (const t of tasks) {
      if (t.status === 'done') doneCount += 1;
      else if (t.status !== 'cancelled') {
        activeCount += 1;
        if (t.dueAt && new Date(t.dueAt).getTime() < renderedAtMs) {
          overdueCount += 1;
        }
      }
    }
    return { total, activeCount, doneCount, overdueCount };
  }, [tasks, total, renderedAtMs]);

  function openCreateForm() {
    setEditingTask(null);
    setTitleInput('');
    setDescInput('');
    setPriorityInput('medium');
    setDueDateInput('');
    setProjectIdInput('');
    setFormError(null);
    setFormOpen(true);
  }

  function openEditForm(task: TaskRecord) {
    setEditingTask(task);
    setTitleInput(task.title);
    setDescInput(task.description ?? '');
    setPriorityInput(task.priority);
    setDueDateInput(task.dueAt ? task.dueAt.slice(0, 10) : '');
    setProjectIdInput(task.projectId ?? '');
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSaveForm(e: FormEvent) {
    e.preventDefault();
    const title = titleInput.trim();
    if (!title) {
      setFormError('Judul task wajib diisi.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    const dueAt = dueDateInput ? new Date(`${dueDateInput}T17:00:00+07:00`).toISOString() : null;

    try {
      if (editingTask) {
        const res = await fetch(`/api/tasks/${editingTask.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            description: descInput.trim() || null,
            priority: priorityInput,
            dueAt,
            projectId: projectIdInput || null,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || 'Gagal memperbarui task.');
        if (selectedTask?.id === editingTask.id) setSelectedTask(json);
      } else {
        const idemKey = `web-task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const res = await fetch('/api/tasks', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idemKey,
          },
          body: JSON.stringify({
            title,
            description: descInput.trim() || null,
            priority: priorityInput,
            dueAt,
            projectId: projectIdInput || null,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || 'Gagal membuat task.');
      }
      setFormOpen(false);
      await refreshTasks(0);
      setOffset(0);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleComplete(task: TaskRecord) {
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      const updated: TaskRecord = await res.json();
      if (selectedTask?.id === task.id) setSelectedTask(updated);
      await refreshTasks(offset);
    }
  }

  async function handleConfirmDelete(taskId: string) {
    const res = await fetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
    if (res.ok) {
      setConfirmDeleteId(null);
      if (selectedTask?.id === taskId) setSelectedTask(null);
      await refreshTasks(offset);
    }
  }

  return (
    <div className="space-y-6">
      {/* Task Overview */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-bold text-[var(--color-text-primary)]">
              Task Management
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">
              Tersimpan persisten di SQLite lokal (`data/anggana-local.sqlite`) &amp; sinkron dengan Home dan Telegram `@aji`.
            </p>
          </div>
          <Button variant="primary" size="md" onClick={openCreateForm} className="shrink-0">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Task Baru</span>
          </Button>
        </div>

        <div className="mt-4 pt-4 border-t border-[var(--color-border)] flex flex-wrap gap-2.5">
          <StatusBadge tone="neutral" label={`Total: ${overview.total}`} />
          <StatusBadge tone="info" label={`Aktif (halaman ini): ${overview.activeCount}`} />
          <StatusBadge tone="success" label={`Selesai: ${overview.doneCount}`} />
          <StatusBadge tone={overview.overdueCount > 0 ? 'warning' : 'neutral'} label={`Overdue: ${overview.overdueCount}`} />
        </div>
      </Card>

      {/* Create / Edit Form */}
      {formOpen && (
        <Card>
          <CardHeader
            title={editingTask ? 'Edit Task' : 'Buat Task Baru'}
            subtitle="Isi judul, prioritas, dan deadline (opsional)"
            action={
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Tutup form task"
                className="h-11 w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-soft)] cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            }
          />
          <form onSubmit={handleSaveForm} className="space-y-4">
            <div>
              <label htmlFor="task-title" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                Judul Task
              </label>
              <input
                id="task-title"
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Contoh: Review draft carousel DIKAJI"
                className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
              />
            </div>

            <div>
              <label htmlFor="task-desc" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                Catatan / Deskripsi
              </label>
              <textarea
                id="task-desc"
                rows={2}
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                placeholder="Detail singkat atau konteks task..."
                className="w-full px-3.5 py-2.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="task-priority" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                  Prioritas
                </label>
                <select
                  id="task-priority"
                  value={priorityInput}
                  onChange={(e) => setPriorityInput(e.target.value as 'low' | 'medium' | 'high' | 'urgent')}
                  className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label htmlFor="task-due" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                  Deadline (WIB)
                </label>
                <input
                  id="task-due"
                  type="date"
                  value={dueDateInput}
                  onChange={(e) => setDueDateInput(e.target.value)}
                  className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
                />
              </div>
              <div>
                <label htmlFor="task-project" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                  Project (Opsional)
                </label>
                <select
                  id="task-project"
                  value={projectIdInput}
                  onChange={(e) => setProjectIdInput(e.target.value)}
                  className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
                >
                  <option value="">Tanpa Project</option>
                  {projectOptions.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      {proj.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {formError && (
              <p className="text-xs font-medium text-[var(--color-danger)]" role="alert">
                {formError}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="primary" size="md" loading={submitting}>
                <span>{editingTask ? 'Simpan Perubahan' : 'Simpan Task'}</span>
              </Button>
              <Button type="button" variant="secondary" size="md" onClick={() => setFormOpen(false)}>
                <span>Batal</span>
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Search & Filters */}
      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="sm:col-span-2 relative">
            <Search className="h-4 w-4 text-[var(--color-text-secondary)] absolute left-3.5 top-3.5" aria-hidden="true" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setOffset(0);
              }}
              placeholder="Cari judul atau deskripsi task..."
              aria-label="Cari task"
              className="w-full min-h-11 h-11 pl-10 pr-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
            />
          </div>
          <select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setOffset(0);
            }}
            className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
          >
            <option value="">Semua Status</option>
            <option value="todo">Todo</option>
            <option value="in_progress">In Progress</option>
            <option value="blocked">Blocked</option>
            <option value="done">Done</option>
          </select>
          <select
            aria-label="Filter prioritas"
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setOffset(0);
            }}
            className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
          >
            <option value="">Semua Prioritas</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      </Card>

      {/* Main Content: Task List + Task Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2">
          {loading && tasks.length === 0 ? (
            <LoadingState message="Memuat daftar task..." />
          ) : error ? (
            <ErrorState
              description={error}
              action={
                <Button variant="primary" size="sm" onClick={() => void refreshTasks(offset)}>
                  Coba lagi
                </Button>
              }
            />
          ) : tasks.length === 0 ? (
            <EmptyState
              title="Belum ada task yang cocok"
              description="Buat task baru atau ubah filter pencarian Anda. Task yang Anda buat bertahan lintas restart dan muncul juga di Home."
              action={
                <Button variant="primary" size="sm" onClick={openCreateForm}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Buat Task Pertama</span>
                </Button>
              }
            />
          ) : (
            <Card>
              <CardHeader
                title="Daftar Task"
                subtitle={`Menampilkan ${tasks.length} dari ${total} task`}
              />
              <ul className="divide-y divide-[var(--color-border)]">
                {tasks.map((task) => {
                  const isDone = task.status === 'done';
                  return (
                    <li key={task.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => void handleToggleComplete(task)}
                            aria-label={isDone ? `Buka kembali ${task.title}` : `Selesaikan ${task.title}`}
                            className="h-11 w-11 -ml-2 -mt-2 inline-flex items-center justify-center rounded-[var(--radius-small)] text-[var(--color-brand)] hover:bg-[var(--color-surface-soft)] shrink-0 cursor-pointer"
                          >
                            {isDone ? (
                              <CheckCircle2 className="h-5 w-5 text-[var(--color-success)]" aria-hidden="true" />
                            ) : (
                              <Circle className="h-5 w-5" aria-hidden="true" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setSelectedTask(task)}
                            className="text-left min-w-0 py-0.5 cursor-pointer"
                          >
                            <p
                              className={`text-sm font-semibold ${
                                isDone
                                  ? 'line-through text-[var(--color-text-secondary)]'
                                  : 'text-[var(--color-text-primary)]'
                              }`}
                            >
                              {task.title}
                            </p>
                            <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                              {formatWibDate(task.dueAt)}
                            </p>
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <StatusBadge tone={mapPriorityTone(task.priority)} label={task.priority} />
                          <button
                            type="button"
                            onClick={() => openEditForm(task)}
                            aria-label={`Edit ${task.title}`}
                            className="h-11 w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-soft)] cursor-pointer"
                          >
                            <Edit3 className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(task.id)}
                            aria-label={`Hapus ${task.title}`}
                            className="h-11 w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] text-[var(--color-danger)] hover:bg-[#FCECEF] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {confirmDeleteId === task.id && (
                        <div className="rounded-[var(--radius-small)] bg-[#FCECEF] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-[var(--color-danger)]">
                            Hapus task ini secara aman?
                          </span>
                          <div className="flex gap-2">
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => void handleConfirmDelete(task.id)}
                            >
                              Ya, Hapus
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Batal
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              {total > limit && (
                <div className="mt-4 pt-4 border-t border-[var(--color-border)] flex items-center justify-between gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={offset === 0}
                    onClick={() => setOffset((o) => Math.max(0, o - limit))}
                  >
                    Sebelumnya
                  </Button>
                  <span className="text-xs text-[var(--color-text-secondary)] tabular-nums">
                    Halaman {Math.floor(offset / limit) + 1} dari {Math.ceil(total / limit)}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={offset + limit >= total}
                    onClick={() => setOffset((o) => o + limit)}
                  >
                    Berikutnya
                  </Button>
                </div>
              )}
            </Card>
          )}
        </div>

        {/* Task Detail Panel */}
        <Card>
          <CardHeader
            title="Task Detail"
            subtitle="Pilih satu task untuk melihat rincian"
          />
          {!selectedTask ? (
            <p className="text-sm text-[var(--color-text-secondary)]">
              Klik judul task pada daftar untuk melihat deskripsi, status, prioritas, dan waktu pembaruan.
            </p>
          ) : (
            <div className="space-y-3 text-sm">
              <div>
                <p className="font-semibold text-[var(--color-text-primary)]">
                  {selectedTask.title}
                </p>
                <p className="text-xs text-[var(--color-text-secondary)] mt-1">
                  {selectedTask.description || 'Tidak ada catatan tambahan.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <StatusBadge tone={mapStatusTone(selectedTask.status)} label={selectedTask.status} />
                <StatusBadge tone={mapPriorityTone(selectedTask.priority)} label={selectedTask.priority} />
              </div>
              <div className="pt-2 border-t border-[var(--color-border)] space-y-1 text-xs text-[var(--color-text-secondary)]">
                <p>Deadline: {formatWibDate(selectedTask.dueAt)}</p>
                <p>Dibuat: {formatWibDate(selectedTask.createdAt)}</p>
                {selectedTask.completedAt && (
                  <p>Selesai: {formatWibDate(selectedTask.completedAt)}</p>
                )}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

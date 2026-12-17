'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Archive, CheckCircle2, Circle, Plus, Trash2 } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';
import { mapProjectStatusTone, type ProjectProgress } from './ProjectsWorkspace';
import type { TaskRecord } from '@/components/tasks/TasksWorkspace';

interface MilestoneRecord {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  status: 'pending' | 'in_progress' | 'completed';
}

interface ProjectDetailData {
  id: string;
  name: string;
  description: string | null;
  status: 'active' | 'paused' | 'completed' | 'archived';
  targetDate: string | null;
  progress: ProjectProgress;
  milestones: MilestoneRecord[];
  linkedTasks: TaskRecord[];
}

export function ProjectDetailView({ projectId }: { projectId: string }) {
  const [detail, setDetail] = useState<ProjectDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [msTitle, setMsTitle] = useState('');
  const [msDue, setMsDue] = useState('');
  const [msSaving, setMsSaving] = useState(false);

  const [taskTitle, setTaskTitle] = useState('');
  const [taskSaving, setTaskSaving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const reloadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Proyek tidak ditemukan.');
      setDetail(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat detail proyek.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    let active = true;
    fetch(`/api/projects/${encodeURIComponent(projectId)}`, { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || 'Proyek tidak ditemukan.');
        return json as ProjectDetailData;
      })
      .then((json) => {
        if (active) setDetail(json);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat detail proyek.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  async function handleAddMilestone(e: FormEvent) {
    e.preventDefault();
    if (!msTitle.trim()) return;
    setMsSaving(true);
    try {
      const dueAt = msDue ? new Date(`${msDue}T17:00:00+07:00`).toISOString() : null;
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/milestones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: msTitle.trim(), dueAt }),
      });
      if (res.ok) {
        setMsTitle('');
        setMsDue('');
        await reloadDetail();
      }
    } finally {
      setMsSaving(false);
    }
  }

  async function handleToggleMilestone(ms: MilestoneRecord) {
    const next = ms.status === 'completed' ? 'pending' : 'completed';
    const res = await fetch(`/api/milestones/${ms.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: next }),
    });
    if (res.ok) await reloadDetail();
  }

  async function handleDeleteMilestone(msId: string) {
    const res = await fetch(`/api/milestones/${msId}`, { method: 'DELETE' });
    if (res.ok) await reloadDetail();
  }

  async function handleAddLinkedTask(e: FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setTaskSaving(true);
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: taskTitle.trim(), projectId }),
      });
      if (res.ok) {
        setTaskTitle('');
        await reloadDetail();
      }
    } finally {
      setTaskSaving(false);
    }
  }

  async function handleToggleLinkedTask(task: TaskRecord) {
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) await reloadDetail();
  }

  async function handleArchive() {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/archive`, { method: 'POST' });
    if (res.ok) {
      setConfirmArchive(false);
      await reloadDetail();
    }
  }

  if (loading && !detail) return <LoadingState message="Memuat detail proyek..." />;
  if (error || !detail) {
    return (
      <ErrorState
        description={error || 'Proyek tidak ditemukan.'}
        action={
          <Link href="/projects">
            <Button variant="secondary" size="sm">Kembali ke Projects</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/projects">
          <Button variant="secondary" size="sm">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Kembali</span>
          </Button>
        </Link>
        {detail.status !== 'archived' && (
          <Button variant="secondary" size="sm" onClick={() => setConfirmArchive(true)}>
            <Archive className="h-4 w-4" aria-hidden="true" />
            <span>Arsipkan Proyek</span>
          </Button>
        )}
      </div>

      {confirmArchive && (
        <Card className="bg-[#FFF4E5] border-[#F6D7AD]">
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="font-medium text-[var(--color-warning)]">
              Arsipkan proyek &ldquo;{detail.name}&rdquo;? Task terhubung tetap dipertahankan.
            </span>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" onClick={() => void handleArchive()}>
                Ya, Arsipkan
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setConfirmArchive(false)}>
                Batal
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Header + Computed Progress */}
      <Card>
        <CardHeader
          title={detail.name}
          subtitle={detail.description || 'Tidak ada deskripsi'}
          action={<StatusBadge tone={mapProjectStatusTone(detail.status)} label={detail.status} />}
        />

        <div className="pt-3 border-t border-[var(--color-border)] space-y-2">
          {!detail.progress.hasTasks ? (
            <p className="text-sm text-[var(--color-text-secondary)]">
              Belum ada task terhubung. Progress akan dihitung otomatis setelah ada task.
            </p>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--color-text-secondary)] tabular-nums">
                  Progress Otomatis: {detail.progress.doneTasks} dari {detail.progress.totalTasks} task selesai
                </span>
                <span className="font-semibold text-[var(--color-brand)] tabular-nums">
                  {detail.progress.percentage}%
                </span>
              </div>
              <div className="h-2.5 rounded-[var(--radius-pill)] bg-[var(--color-background)] overflow-hidden">
                <div
                  className="h-full bg-[var(--color-brand)] transition-[width] duration-200"
                  style={{ width: `${detail.progress.percentage ?? 0}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Milestones Section */}
        <Card>
          <CardHeader title="Milestones" subtitle="Target bertahap proyek" />
          <form onSubmit={handleAddMilestone} className="flex flex-col sm:flex-row gap-2 mb-4">
            <input
              type="text"
              value={msTitle}
              onChange={(e) => setMsTitle(e.target.value)}
              placeholder="Tambah milestone..."
              aria-label="Judul milestone"
              className="w-full sm:flex-1 min-w-0 min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] text-sm"
            />
            <input
              type="date"
              value={msDue}
              onChange={(e) => setMsDue(e.target.value)}
              aria-label="Tanggal milestone"
              className="w-full sm:w-36 min-h-11 h-11 px-2.5 rounded-[var(--radius-small)] border border-[var(--color-border)] text-sm"
            />
            <Button type="submit" variant="primary" size="md" loading={msSaving} className="shrink-0">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah</span>
            </Button>
          </form>

          {detail.milestones.length === 0 ? (
            <EmptyState
              title="Belum ada milestone"
              description="Tambahkan milestone untuk menandai target penting proyek."
            />
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {detail.milestones.map((ms) => {
                const done = ms.status === 'completed';
                return (
                  <li key={ms.id} className="py-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleMilestone(ms)}
                      className="flex items-center gap-2.5 text-left min-w-0 min-h-11 cursor-pointer"
                    >
                      {done ? (
                        <CheckCircle2 className="h-5 w-5 text-[var(--color-success)] shrink-0" aria-hidden="true" />
                      ) : (
                        <Circle className="h-5 w-5 text-[var(--color-brand)] shrink-0" aria-hidden="true" />
                      )}
                      <span className={`text-sm font-medium truncate ${done ? 'line-through text-[var(--color-text-secondary)]' : ''}`}>
                        {ms.title}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMilestone(ms.id)}
                      aria-label={`Hapus milestone ${ms.title}`}
                      className="h-11 w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] text-[var(--color-danger)] hover:bg-[#FCECEF] shrink-0 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Linked Tasks Section */}
        <Card>
          <CardHeader title="Linked Tasks" subtitle="Task yang memengaruhi progress proyek" />
          <form onSubmit={handleAddLinkedTask} className="flex flex-col sm:flex-row gap-2 mb-4">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Tambah task ke proyek ini..."
              aria-label="Judul task proyek"
              className="w-full sm:flex-1 min-w-0 min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] text-sm"
            />
            <Button type="submit" variant="primary" size="md" loading={taskSaving} className="shrink-0">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah</span>
            </Button>
          </form>

          {detail.linkedTasks.length === 0 ? (
            <EmptyState
              title="Belum ada task terhubung"
              description="Tambahkan task baru di atas atau hubungkan task melalui halaman Tasks."
            />
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {detail.linkedTasks.map((t) => {
                const done = t.status === 'done';
                return (
                  <li key={t.id} className="py-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleLinkedTask(t)}
                      className="flex items-center gap-2.5 text-left min-w-0 min-h-11 cursor-pointer"
                    >
                      {done ? (
                        <CheckCircle2 className="h-5 w-5 text-[var(--color-success)] shrink-0" aria-hidden="true" />
                      ) : (
                        <Circle className="h-5 w-5 text-[var(--color-brand)] shrink-0" aria-hidden="true" />
                      )}
                      <span className={`text-sm font-medium truncate ${done ? 'line-through text-[var(--color-text-secondary)]' : ''}`}>
                        {t.title}
                      </span>
                    </button>
                    <StatusBadge tone={done ? 'success' : 'neutral'} label={t.status} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

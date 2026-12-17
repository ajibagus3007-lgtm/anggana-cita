'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Archive, ArrowRight, Edit3, FolderKanban, Plus, Search, X } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';

export interface ProjectProgress {
  totalTasks: number;
  doneTasks: number;
  percentage: number | null;
  hasTasks: boolean;
}

export interface ProjectRecord {
  id: string;
  name: string;
  description: string | null;
  status: 'active' | 'paused' | 'completed' | 'archived';
  targetDate: string | null;
  createdAt: string;
  updatedAt: string;
  progress?: ProjectProgress;
  milestoneCount?: number;
}

export function mapProjectStatusTone(status: string): StatusTone {
  if (status === 'active') return 'success';
  if (status === 'completed') return 'info';
  if (status === 'paused') return 'warning';
  return 'neutral';
}

export function ProjectsWorkspace() {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Create / Edit Form
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectRecord | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [targetDateInput, setTargetDateInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);

  const buildQuery = useCallback(() => {
    const p = new URLSearchParams();
    p.set('limit', '50');
    if (searchInput.trim()) p.set('q', searchInput.trim());
    if (statusFilter) p.set('status', statusFilter);
    return p.toString();
  }, [searchInput, statusFilter]);

  const reloadProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects?${buildQuery()}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal memuat proyek.');
      setProjects(json.data ?? []);
      setTotal(json.meta?.total ?? (json.data?.length ?? 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghubungi server.');
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => {
    let active = true;
    fetch(`/api/projects?${buildQuery()}`, { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || 'Gagal memuat proyek.');
        return json;
      })
      .then((json) => {
        if (!active) return;
        setProjects(json.data ?? []);
        setTotal(json.meta?.total ?? (json.data?.length ?? 0));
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
  }, [buildQuery]);

  function openCreate() {
    setEditing(null);
    setNameInput('');
    setDescInput('');
    setTargetDateInput('');
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(proj: ProjectRecord) {
    setEditing(proj);
    setNameInput(proj.name);
    setDescInput(proj.description ?? '');
    setTargetDateInput(proj.targetDate ?? '');
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    const name = nameInput.trim();
    if (!name) {
      setFormError('Nama proyek wajib diisi.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const url = editing ? `/api/projects/${editing.id}` : '/api/projects';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description: descInput.trim() || null,
          targetDate: targetDateInput || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal menyimpan proyek.');
      setFormOpen(false);
      await reloadProjects();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleArchive(projectId: string) {
    const res = await fetch(`/api/projects/${projectId}/archive`, { method: 'POST' });
    if (res.ok) {
      setConfirmArchiveId(null);
      await reloadProjects();
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-bold text-[var(--color-text-primary)]">
              Project Management
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">
              Proyek persisten di SQLite dengan milestone dan progress otomatis dari task terhubung.
            </p>
          </div>
          <Button variant="primary" size="md" onClick={openCreate} className="shrink-0">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Proyek Baru</span>
          </Button>
        </div>

        <div className="mt-4 pt-4 border-t border-[var(--color-border)] flex flex-wrap gap-2.5">
          <StatusBadge tone="neutral" label={`Total Proyek: ${total}`} />
          <StatusBadge
            tone="success"
            label={`Aktif: ${projects.filter((p) => p.status === 'active').length}`}
          />
        </div>
      </Card>

      {formOpen && (
        <Card>
          <CardHeader
            title={editing ? 'Edit Proyek' : 'Buat Proyek Baru'}
            subtitle="Progress akan dihitung otomatis dari task yang terhubung"
            action={
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Tutup form proyek"
                className="h-11 w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-soft)] cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            }
          />
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label htmlFor="proj-name" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                Nama Proyek
              </label>
              <input
                id="proj-name"
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Contoh: Kibulogi"
                className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
              />
            </div>
            <div>
              <label htmlFor="proj-desc" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                Deskripsi
              </label>
              <textarea
                id="proj-desc"
                rows={2}
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                placeholder="Ringkasan tujuan proyek..."
                className="w-full px-3.5 py-2.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
              />
            </div>
            <div>
              <label htmlFor="proj-target" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                Target Selesai (opsional)
              </label>
              <input
                id="proj-target"
                type="date"
                value={targetDateInput}
                onChange={(e) => setTargetDateInput(e.target.value)}
                className="w-full sm:w-64 min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
              />
            </div>

            {formError && (
              <p className="text-xs font-medium text-[var(--color-danger)]" role="alert">
                {formError}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="primary" size="md" loading={submitting}>
                <span>{editing ? 'Simpan Perubahan' : 'Simpan Proyek'}</span>
              </Button>
              <Button type="button" variant="secondary" size="md" onClick={() => setFormOpen(false)}>
                <span>Batal</span>
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Search & Status Filter */}
      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 relative">
            <Search className="h-4 w-4 text-[var(--color-text-secondary)] absolute left-3.5 top-3.5" aria-hidden="true" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nama atau deskripsi proyek..."
              aria-label="Cari proyek"
              className="w-full min-h-11 h-11 pl-10 pr-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
            />
          </div>
          <select
            aria-label="Filter status proyek"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
          >
            <option value="">Semua Status</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="completed">Completed</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </Card>

      {/* Project Cards */}
      {loading && projects.length === 0 ? (
        <LoadingState message="Memuat daftar proyek..." />
      ) : error ? (
        <ErrorState
          description={error}
          action={
            <Button variant="primary" size="sm" onClick={() => void reloadProjects()}>
              Coba lagi
            </Button>
          }
        />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-6 w-6" aria-hidden="true" />}
          title="Belum ada proyek"
          description="Buat proyek baru untuk mulai mengelompokkan milestone dan task terkait."
          action={
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Buat Proyek Pertama</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {projects.map((proj) => {
            const prog = proj.progress;
            return (
              <Card key={proj.id} variant="interactive">
                <CardHeader
                  title={proj.name}
                  subtitle={proj.description || 'Belum ada deskripsi'}
                  action={<StatusBadge tone={mapProjectStatusTone(proj.status)} label={proj.status} />}
                />

                <div className="space-y-3 pt-2 border-t border-[var(--color-border)]">
                  {!prog?.hasTasks ? (
                    <p className="text-xs text-[var(--color-text-secondary)]">
                      Belum ada task terhubung ke proyek ini.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[var(--color-text-secondary)] tabular-nums">
                          {prog.doneTasks} / {prog.totalTasks} task selesai
                        </span>
                        <span className="font-semibold text-[var(--color-brand)] tabular-nums">
                          {prog.percentage}%
                        </span>
                      </div>
                      <div className="h-2 rounded-[var(--radius-pill)] bg-[var(--color-background)] overflow-hidden">
                        <div
                          className="h-full bg-[var(--color-brand)] transition-[width] duration-200"
                          style={{ width: `${prog.percentage ?? 0}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <Link href={`/projects/${proj.id}`}>
                      <Button variant="secondary" size="sm">
                        <span>Buka Detail</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </Link>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(proj)}
                        aria-label={`Edit ${proj.name}`}
                        className="h-11 w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-soft)] cursor-pointer"
                      >
                        <Edit3 className="h-4 w-4" aria-hidden="true" />
                      </button>
                      {proj.status !== 'archived' && (
                        <button
                          type="button"
                          onClick={() => setConfirmArchiveId(proj.id)}
                          aria-label={`Arsipkan ${proj.name}`}
                          className="h-11 w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] text-[var(--color-warning)] hover:bg-[#FFF4E5] cursor-pointer"
                        >
                          <Archive className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {confirmArchiveId === proj.id && (
                    <div className="rounded-[var(--radius-small)] bg-[#FFF4E5] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--color-warning)]">
                        Arsipkan proyek ini? Task terhubung tetap aman.
                      </span>
                      <div className="flex gap-2">
                        <Button variant="primary" size="sm" onClick={() => void handleArchive(proj.id)}>
                          Ya, Arsipkan
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => setConfirmArchiveId(null)}>
                          Batal
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

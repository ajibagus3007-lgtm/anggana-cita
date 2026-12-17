'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Archive, BookOpen, Check, Edit3, Plus, Search, ShieldAlert, X } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';

const CATEGORIES = ['Personal', 'Professional', 'Projects', 'Preferences', 'Decisions', 'Goals'] as const;

interface MemoryRecord {
  id: string;
  category: string;
  key: string;
  value: string;
  source: string;
  sensitivity: 'normal' | 'private' | 'restricted';
  ai_eligible: boolean;
  status: 'active' | 'proposed' | 'archived';
  created_at: string;
  updated_at: string;
}

interface AuditEntry {
  id: string;
  actionType: string;
  entityId: string | null;
  outcome: string;
  details: Record<string, unknown>;
  createdAt: string;
}

function mapSensitivityTone(s: string): StatusTone {
  if (s === 'restricted') return 'danger';
  if (s === 'private') return 'warning';
  return 'success';
}

export function MemoryCenterWorkspace() {
  const [tab, setTab] = useState<'active' | 'proposed' | 'archived' | 'audit'>('active');
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [proposals, setProposals] = useState<MemoryRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Create / Edit Form
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MemoryRecord | null>(null);
  const [catInput, setCatInput] = useState<string>('Personal');
  const [keyInput, setKeyInput] = useState('');
  const [valInput, setValInput] = useState('');
  const [sensInput, setSensInput] = useState<'normal' | 'private' | 'restricted'>('normal');
  const [aiEligibleInput, setAiEligibleInput] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    const p = new URLSearchParams();
    p.set('status', tab === 'archived' ? 'archived' : 'active');
    p.set('includeSensitive', 'true');
    if (searchInput.trim()) p.set('q', searchInput.trim());
    if (categoryFilter) p.set('category', categoryFilter);

    const [memRes, propRes, auditRes] = await Promise.all([
      fetch(`/api/memories?${p.toString()}`, { cache: 'no-store' }),
      fetch('/api/memories/proposals', { cache: 'no-store' }),
      fetch('/api/memories/audit', { cache: 'no-store' }),
    ]);

    if (!memRes.ok) throw new Error('Gagal memuat Structured Memory.');
    const memJson = await memRes.json();
    const propJson = propRes.ok ? await propRes.json() : { data: [] };
    const auditJson = auditRes.ok ? await auditRes.json() : { data: [] };

    setMemories(memJson.data || []);
    setProposals(propJson.data || []);
    setAuditLogs(auditJson.data || []);
  }, [tab, searchInput, categoryFilter]);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => fetchAll())
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat memori.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAll]);

  function openCreateForm() {
    setEditing(null);
    setCatInput('Personal');
    setKeyInput('');
    setValInput('');
    setSensInput('normal');
    setAiEligibleInput(true);
    setFormError(null);
    setFormOpen(true);
  }

  function openEditForm(m: MemoryRecord) {
    setEditing(m);
    setCatInput(m.category);
    setKeyInput(m.key);
    setValInput(m.value);
    setSensInput(m.sensitivity);
    setAiEligibleInput(m.sensitivity === 'normal' ? m.ai_eligible : false);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!keyInput.trim() || !valInput.trim()) {
      setFormError('Key dan Value wajib diisi.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    const effectiveAi = sensInput === 'normal' ? aiEligibleInput : false;

    try {
      if (editing) {
        const res = await fetch(`/api/memories/${editing.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: catInput,
            key: keyInput.trim(),
            value: valInput.trim(),
            sensitivity: sensInput,
            ai_eligible: effectiveAi,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || 'Gagal memperbarui memori.');
      } else {
        const res = await fetch('/api/memories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: catInput,
            key: keyInput.trim(),
            value: valInput.trim(),
            sensitivity: sensInput,
            aiEligible: effectiveAi,
            status: 'active',
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || 'Gagal membuat memori.');
      }
      setFormOpen(false);
      await fetchAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleProposalDecision(id: string, action: 'approve' | 'reject') {
    const res = await fetch(`/api/memories/${id}/${action}`, { method: 'POST' });
    if (res.ok) await fetchAll();
  }

  async function handleArchive(id: string) {
    const res = await fetch(`/api/memories/${id}/archive`, { method: 'POST' });
    if (res.ok) {
      setConfirmArchiveId(null);
      await fetchAll();
    }
  }

  const displayedList = tab === 'proposed' ? proposals : memories;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-bold text-[var(--color-text-primary)]">
              Memory Center &amp; Knowledge Base
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">
              6 kategori Structured Memory di SQLite lokal dengan kontrol sensitivitas dan AI eligibility.
            </p>
          </div>
          <Button variant="primary" size="md" onClick={openCreateForm} className="shrink-0">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Memori Baru</span>
          </Button>
        </div>

        <div className="mt-4 pt-4 border-t border-[var(--color-border)] flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('active')}
            className={`min-h-11 px-4 rounded-[var(--radius-small)] text-sm font-medium transition-colors ${
              tab === 'active'
                ? 'bg-[var(--color-brand)] text-white'
                : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            Active
          </button>
          <button
            type="button"
            onClick={() => setTab('proposed')}
            className={`min-h-11 px-4 rounded-[var(--radius-small)] text-sm font-medium transition-colors ${
              tab === 'proposed'
                ? 'bg-[var(--color-brand)] text-white'
                : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            Proposals ({proposals.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('archived')}
            className={`min-h-11 px-4 rounded-[var(--radius-small)] text-sm font-medium transition-colors ${
              tab === 'archived'
                ? 'bg-[var(--color-brand)] text-white'
                : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            Archived
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`min-h-11 px-4 rounded-[var(--radius-small)] text-sm font-medium transition-colors ${
              tab === 'audit'
                ? 'bg-[var(--color-brand)] text-white'
                : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            Audit Trail
          </button>
        </div>
      </Card>

      {formOpen && (
        <Card>
          <CardHeader
            title={editing ? 'Edit Memori' : 'Tambah Memori Baru'}
            subtitle="Data private atau restricted otomatis dikecualikan dari konteks AI"
            action={
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] hover:bg-[var(--color-surface-subtle)]"
                aria-label="Tutup form memori"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            }
          />
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="mem-cat" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                  Kategori
                </label>
                <select
                  id="mem-cat"
                  value={catInput}
                  onChange={(e) => setCatInput(e.target.value)}
                  className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mem-sens" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                  Sensitivitas
                </label>
                <select
                  id="mem-sens"
                  value={sensInput}
                  onChange={(e) => {
                    const next = e.target.value as 'normal' | 'private' | 'restricted';
                    setSensInput(next);
                    if (next !== 'normal') setAiEligibleInput(false);
                  }}
                  className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
                >
                  <option value="normal">normal (AI boleh baca jika diizinkan)</option>
                  <option value="private">private (tidak dikirim ke AI)</option>
                  <option value="restricted">restricted (tidak dikirim ke AI)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="mem-key" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                Key / Topik
              </label>
              <input
                id="mem-key"
                type="text"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="Contoh: gaya_komunikasi"
                className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
              />
            </div>

            <div>
              <label htmlFor="mem-val" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                Value / Isi Memori
              </label>
              <textarea
                id="mem-val"
                rows={3}
                value={valInput}
                onChange={(e) => setValInput(e.target.value)}
                placeholder="Isi fakta yang terkonfirmasi..."
                className="w-full px-3.5 py-2.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
              />
            </div>

            <label className="inline-flex items-center gap-2.5 min-h-11 cursor-pointer">
              <input
                type="checkbox"
                checked={sensInput === 'normal' ? aiEligibleInput : false}
                disabled={sensInput !== 'normal'}
                onChange={(e) => setAiEligibleInput(e.target.checked)}
                className="h-4 w-4 accent-[var(--color-brand)]"
              />
              <span className="text-sm text-[var(--color-text-primary)]">
                Izinkan masuk ke konteks AI (hanya berlaku untuk sensitivitas <code>normal</code>)
              </span>
            </label>

            {formError && (
              <p role="alert" className="text-xs font-medium text-[var(--color-danger)]">{formError}</p>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>Batal</Button>
              <Button type="submit" variant="primary" disabled={submitting}>
                {submitting ? 'Menyimpan...' : 'Simpan Memori'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {tab !== 'audit' && tab !== 'proposed' && (
        <Card>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="h-4 w-4 text-[var(--color-text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari key atau isi memori..."
                aria-label="Cari memori"
                className="w-full min-h-11 h-11 pl-10 pr-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter kategori memori"
              className="min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
            >
              <option value="">Semua Kategori</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </Card>
      )}

      {error ? (
        <ErrorState
          description={error}
          action={<Button size="sm" variant="secondary" onClick={() => fetchAll()}>Coba Lagi</Button>}
        />
      ) : loading ? (
        <LoadingState message="Memuat memori..." />
      ) : tab === 'audit' ? (
        <Card>
          <CardHeader title="Audit Log Memori" subtitle="Riwayat pembuatan, perubahan, approval, dan arsip" />
          {auditLogs.length === 0 ? (
            <p className="text-sm text-[var(--color-text-secondary)]">Belum ada catatan audit memori.</p>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {auditLogs.map((log) => (
                <li key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--color-text-primary)]">{log.actionType}</p>
                    <p className="text-xs text-[var(--color-text-secondary)] truncate">
                      {log.entityId ? `ID: ${log.entityId.slice(0, 8)} • ` : ''}{log.createdAt}
                    </p>
                  </div>
                  <StatusBadge tone="info" label={log.outcome} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : displayedList.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" aria-hidden="true" />}
          title={tab === 'proposed' ? 'Tidak ada proposal menunggu review' : 'Belum ada memori di kategori ini'}
          description="Tambahkan memori baru atau ajukan melalui Telegram @aji remember [info]."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {displayedList.map((m) => (
            <Card key={m.id} className="flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone="info" label={m.category} />
                  <StatusBadge tone={mapSensitivityTone(m.sensitivity)} label={m.sensitivity} />
                  <StatusBadge
                    tone={m.ai_eligible ? 'success' : 'neutral'}
                    label={m.ai_eligible ? 'AI eligible' : 'AI excluded'}
                  />
                </div>
                <p className="text-sm font-semibold text-[var(--color-text-primary)]">{m.key}</p>
                <p className="text-sm text-[var(--color-text-secondary)] whitespace-pre-wrap">{m.value}</p>
              </div>

              <div className="pt-3 border-t border-[var(--color-border)] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--color-text-secondary)]">Sumber: {m.source}</span>
                {m.status === 'proposed' ? (
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="primary" onClick={() => handleProposalDecision(m.id, 'approve')}>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Approve</span>
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => handleProposalDecision(m.id, 'reject')}>
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reject</span>
                    </Button>
                  </div>
                ) : m.status === 'active' ? (
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => openEditForm(m)}>
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    {confirmArchiveId === m.id ? (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleArchive(m.id)}
                          className="text-[var(--color-danger)] border-[var(--color-danger)]"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Konfirmasi Arsip</span>
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setConfirmArchiveId(null)}>Batal</Button>
                      </div>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setConfirmArchiveId(m.id)}>
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Forget / Arsip</span>
                      </Button>
                    )}
                  </div>
                ) : (
                  <StatusBadge tone="neutral" label="archived" />
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

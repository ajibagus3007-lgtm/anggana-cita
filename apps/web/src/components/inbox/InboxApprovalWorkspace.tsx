'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRightCircle,
  Check,
  Clock,
  Inbox as InboxIcon,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';

interface InboxItem {
  id: string;
  title: string;
  body: string | null;
  source: string;
  category: string;
  status: 'new' | 'ready' | 'needs_fix' | 'converted' | 'archived';
  linkedTaskId: string | null;
  createdAt: string;
  updatedAt: string;
  auditTrail?: AuditEntry[];
}

interface ApprovalItem {
  id: string;
  actionType: string;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  status: 'pending' | 'approved' | 'rejected';
  payload: Record<string, unknown>;
  payloadHash: string;
  hashValid: boolean;
  isExpired: boolean;
  expiresAt: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  auditTrail?: AuditEntry[];
}

interface AuditEntry {
  id: string;
  actorType: string;
  actionType: string;
  outcome: string;
  createdAt: string;
}

function mapInboxStatusTone(status: string): StatusTone {
  if (status === 'ready' || status === 'converted') return 'success';
  if (status === 'needs_fix') return 'warning';
  if (status === 'new') return 'info';
  return 'neutral';
}

function mapRiskTone(risk: string): StatusTone {
  if (risk === 'critical' || risk === 'high') return 'danger';
  if (risk === 'medium') return 'warning';
  return 'info';
}

function mapApprovalStatusTone(status: string): StatusTone {
  if (status === 'approved') return 'success';
  if (status === 'rejected') return 'danger';
  return 'warning';
}

function formatWib(iso: string | null) {
  if (!iso) return 'Tanpa batas waktu';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Tanpa batas waktu';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d) + ' WIB';
}

export function InboxApprovalWorkspace() {
  const [tab, setTab] = useState<'inbox' | 'approvals'>('inbox');

  // Inbox state
  const [inboxItems, setInboxItems] = useState<InboxItem[]>([]);
  const [selectedInbox, setSelectedInbox] = useState<InboxItem | null>(null);
  const [inboxSearch, setInboxSearch] = useState('');
  const [inboxStatusFilter, setInboxStatusFilter] = useState('');
  const [inboxCatFilter, setInboxCatFilter] = useState('');
  const [inboxFormOpen, setInboxFormOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newCat, setNewCat] = useState('task');
  const [newStatus, setNewStatus] = useState<'new' | 'ready' | 'needs_fix'>('new');
  const [inboxSubmitting, setInboxSubmitting] = useState(false);
  const [inboxMsg, setInboxMsg] = useState<string | null>(null);

  // Approvals state
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [selectedApproval, setSelectedApproval] = useState<ApprovalItem | null>(null);
  const [approvalFilter, setApprovalFilter] = useState('pending');
  const [rejectReason, setRejectReason] = useState('');
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const p = new URLSearchParams();
    p.set('limit', '50');
    if (inboxSearch.trim()) p.set('q', inboxSearch.trim());
    if (inboxStatusFilter) p.set('status', inboxStatusFilter);
    if (inboxCatFilter) p.set('category', inboxCatFilter);

    const aUrl = approvalFilter === 'all' ? '/api/approvals' : `/api/approvals?status=${approvalFilter}`;

    const [iRes, aRes] = await Promise.all([
      fetch(`/api/inbox?${p.toString()}`, { cache: 'no-store' }),
      fetch(aUrl, { cache: 'no-store' }),
    ]);
    if (!iRes.ok || !aRes.ok) throw new Error('Gagal memuat Inbox & Approval Center.');
    const iJson = await iRes.json();
    const aJson = await aRes.json();
    setInboxItems(iJson.data || []);
    setApprovals(aJson.data || []);
  }, [inboxSearch, inboxStatusFilter, inboxCatFilter, approvalFilter]);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => loadData())
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat data.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  async function handleSelectInbox(item: InboxItem) {
    setInboxMsg(null);
    const res = await fetch(`/api/inbox/${item.id}`, { cache: 'no-store' });
    if (res.ok) {
      setSelectedInbox(await res.json());
    } else {
      setSelectedInbox(item);
    }
  }

  async function handleCreateInbox(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setInboxSubmitting(true);
    setInboxMsg(null);
    try {
      const res = await fetch('/api/inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle.trim(),
          body: newBody.trim() || null,
          category: newCat,
          status: newStatus,
          source: 'web',
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || 'Gagal menambah item inbox.');
      }
      setNewTitle('');
      setNewBody('');
      setInboxFormOpen(false);
      await loadData();
    } catch (err) {
      setInboxMsg(err instanceof Error ? err.message : 'Gagal menyimpan.');
    } finally {
      setInboxSubmitting(false);
    }
  }

  async function handleUpdateInboxStatus(itemId: string, status: 'new' | 'ready' | 'needs_fix') {
    const res = await fetch(`/api/inbox/${itemId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      const detailRes = await fetch(`/api/inbox/${itemId}`, { cache: 'no-store' });
      if (detailRes.ok) setSelectedInbox(await detailRes.json());
      await loadData();
    }
  }

  async function handleConvertToTask(item: InboxItem) {
    setInboxMsg(null);
    const res = await fetch(`/api/inbox/${item.id}/convert-to-task`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priority: 'medium' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setInboxMsg(json.message || 'Gagal mengonversi ke task.');
      return;
    }
    setInboxMsg(`Berhasil dikonversi menjadi task [${json.task.id.slice(0, 8)}].`);
    const detailRes = await fetch(`/api/inbox/${item.id}`, { cache: 'no-store' });
    if (detailRes.ok) setSelectedInbox(await detailRes.json());
    await loadData();
  }

  async function handleSelectApproval(appr: ApprovalItem) {
    setApprovalNotice(null);
    const res = await fetch(`/api/approvals/${appr.id}`, { cache: 'no-store' });
    if (res.ok) {
      setSelectedApproval(await res.json());
    } else {
      setSelectedApproval(appr);
    }
  }

  async function handleApprovalDecision(approvalId: string, decision: 'approve' | 'reject') {
    setDecidingId(approvalId);
    setApprovalNotice(null);
    const idemKey = `web-appr-${approvalId}-${decision}-${Date.now()}`;
    try {
      const res = await fetch(`/api/approvals/${approvalId}/decision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idemKey,
        },
        body: JSON.stringify({
          decision,
          reason: decision === 'reject' ? rejectReason.trim() || null : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || 'Keputusan approval ditolak oleh backend.');
      }
      setRejectReason('');
      setApprovalNotice(`Approval berhasil diputuskan: ${json.status}.`);
      const detailRes = await fetch(`/api/approvals/${approvalId}`, { cache: 'no-store' });
      if (detailRes.ok) setSelectedApproval(await detailRes.json());
      await loadData();
    } catch (err) {
      setApprovalNotice(err instanceof Error ? err.message : 'Terjadi kesalahan approval.');
    } finally {
      setDecidingId(null);
    }
  }

  const pendingApprovalCount = approvals.filter((a) => a.status === 'pending').length;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-bold text-[var(--color-text-primary)]">
              Universal Inbox &amp; Approval Center
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">
              Intake materi lintas kanal dan persetujuan tindakan berisiko dengan verifikasi payload hash &amp; expiry di backend.
            </p>
          </div>
          {tab === 'inbox' && (
            <Button variant="primary" size="md" onClick={() => setInboxFormOpen((v) => !v)} className="shrink-0">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Item Inbox Baru</span>
            </Button>
          )}
        </div>

        <div className="mt-4 pt-4 border-t border-[var(--color-border)] flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('inbox')}
            className={`min-h-11 px-4 rounded-[var(--radius-small)] text-sm font-medium transition-colors ${
              tab === 'inbox'
                ? 'bg-[var(--color-brand)] text-white'
                : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            Universal Inbox ({inboxItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('approvals')}
            className={`min-h-11 px-4 rounded-[var(--radius-small)] text-sm font-medium transition-colors ${
              tab === 'approvals'
                ? 'bg-[var(--color-brand)] text-white'
                : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            Approval Center ({pendingApprovalCount} pending)
          </button>
        </div>
      </Card>

      {error ? (
        <ErrorState
          description={error}
          action={<Button size="sm" variant="secondary" onClick={() => loadData()}>Coba Lagi</Button>}
        />
      ) : loading ? (
        <LoadingState message="Memuat Inbox & Approvals..." />
      ) : tab === 'inbox' ? (
        <div className="space-y-6">
          {inboxFormOpen && (
            <Card>
              <CardHeader
                title="Tambah Item Inbox"
                subtitle="Catat intake baru untuk dipilah atau dikonversi menjadi task"
                action={
                  <button
                    type="button"
                    onClick={() => setInboxFormOpen(false)}
                    className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] hover:bg-[var(--color-surface-subtle)]"
                    aria-label="Tutup form inbox"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                }
              />
              <form onSubmit={handleCreateInbox} className="space-y-4">
                <div>
                  <label htmlFor="inbox-title" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                    Judul Item
                  </label>
                  <input
                    id="inbox-title"
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Contoh: Ide episode TOS tentang AI Literacy"
                    className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
                  />
                </div>
                <div>
                  <label htmlFor="inbox-body" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                    Catatan / Isi
                  </label>
                  <textarea
                    id="inbox-body"
                    rows={2}
                    value={newBody}
                    onChange={(e) => setNewBody(e.target.value)}
                    placeholder="Detail singkat atau referensi..."
                    className="w-full px-3.5 py-2.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="inbox-cat" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                      Kategori
                    </label>
                    <select
                      id="inbox-cat"
                      value={newCat}
                      onChange={(e) => setNewCat(e.target.value)}
                      className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
                    >
                      <option value="task">task</option>
                      <option value="idea">idea</option>
                      <option value="note">note</option>
                      <option value="approval">approval</option>
                      <option value="general">general</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="inbox-status" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                      Status Awal
                    </label>
                    <select
                      id="inbox-status"
                      value={newStatus}
                      onChange={(e) => setNewStatus(e.target.value as 'new' | 'ready' | 'needs_fix')}
                      className="w-full min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
                    >
                      <option value="new">new</option>
                      <option value="ready">ready</option>
                      <option value="needs_fix">needs_fix</option>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setInboxFormOpen(false)}>Batal</Button>
                  <Button type="submit" variant="primary" disabled={inboxSubmitting}>
                    {inboxSubmitting ? 'Menyimpan...' : 'Simpan ke Inbox'}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          <Card>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2 relative">
                <Search className="h-4 w-4 text-[var(--color-text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  value={inboxSearch}
                  onChange={(e) => setInboxSearch(e.target.value)}
                  placeholder="Cari item inbox..."
                  aria-label="Cari item inbox"
                  className="w-full min-h-11 h-11 pl-10 pr-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
                />
              </div>
              <select
                value={inboxStatusFilter}
                onChange={(e) => setInboxStatusFilter(e.target.value)}
                aria-label="Filter status inbox"
                className="min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
              >
                <option value="">Semua Status</option>
                <option value="new">new</option>
                <option value="ready">ready</option>
                <option value="needs_fix">needs_fix</option>
                <option value="converted">converted</option>
              </select>
              <select
                value={inboxCatFilter}
                onChange={(e) => setInboxCatFilter(e.target.value)}
                aria-label="Filter kategori inbox"
                className="min-h-11 h-11 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
              >
                <option value="">Semua Kategori</option>
                <option value="task">task</option>
                <option value="idea">idea</option>
                <option value="note">note</option>
                <option value="approval">approval</option>
                <option value="general">general</option>
              </select>
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-3">
              {inboxItems.length === 0 ? (
                <EmptyState
                  icon={<InboxIcon className="h-6 w-6" aria-hidden="true" />}
                  title="Inbox kosong"
                  description="Belum ada item intake yang sesuai filter."
                />
              ) : (
                inboxItems.map((item) => (
                  <Card
                    key={item.id}
                    className={`cursor-pointer transition-colors ${
                      selectedInbox?.id === item.id ? 'ring-2 ring-[var(--color-brand)]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectInbox(item)}
                      className="w-full text-left space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--color-text-primary)]">{item.title}</span>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge tone="neutral" label={item.category} />
                          <StatusBadge tone={mapInboxStatusTone(item.status)} label={item.status} />
                        </div>
                      </div>
                      {item.body && (
                        <p className="text-xs text-[var(--color-text-secondary)] line-clamp-2">{item.body}</p>
                      )}
                      <p className="text-[11px] text-[var(--color-text-secondary)]">
                        Sumber: {item.source} • {formatWib(item.updatedAt)}
                      </p>
                    </button>
                  </Card>
                ))
              )}
            </div>

            <div className="lg:col-span-5">
              {selectedInbox ? (
                <Card className="space-y-4">
                  <CardHeader
                    title="Detail Item Inbox"
                    subtitle={`ID: ${selectedInbox.id.slice(0, 8)}`}
                    action={<StatusBadge tone={mapInboxStatusTone(selectedInbox.status)} label={selectedInbox.status} />}
                  />
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-[var(--color-text-primary)]">{selectedInbox.title}</p>
                    <p className="text-sm text-[var(--color-text-secondary)] whitespace-pre-wrap">
                      {selectedInbox.body || 'Tidak ada catatan tambahan.'}
                    </p>
                  </div>

                  {selectedInbox.status !== 'converted' && (
                    <div className="space-y-3 pt-3 border-t border-[var(--color-border)]">
                      <div className="flex flex-wrap gap-2">
                        {(['new', 'ready', 'needs_fix'] as const).map((st) => (
                          <Button
                            key={st}
                            size="sm"
                            variant={selectedInbox.status === st ? 'primary' : 'secondary'}
                            onClick={() => handleUpdateInboxStatus(selectedInbox.id, st)}
                          >
                            {st}
                          </Button>
                        ))}
                      </div>
                      <Button
                        size="md"
                        variant="primary"
                        onClick={() => handleConvertToTask(selectedInbox)}
                        className="w-full"
                      >
                        <ArrowRightCircle className="h-4 w-4" aria-hidden="true" />
                        <span>Convert ke Task</span>
                      </Button>
                    </div>
                  )}

                  {selectedInbox.linkedTaskId && (
                    <p className="text-xs font-medium text-[var(--color-success)]">
                      Terhubung ke Task ID: {selectedInbox.linkedTaskId.slice(0, 8)}
                    </p>
                  )}

                  {inboxMsg && (
                    <p className="text-xs font-medium text-[var(--color-brand)]">{inboxMsg}</p>
                  )}

                  {selectedInbox.auditTrail && selectedInbox.auditTrail.length > 0 && (
                    <div className="pt-3 border-t border-[var(--color-border)] space-y-1.5">
                      <p className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wide">
                        Audit Trail
                      </p>
                      <ul className="space-y-1 text-xs text-[var(--color-text-secondary)]">
                        {selectedInbox.auditTrail.map((a) => (
                          <li key={a.id}>
                            {a.actionType} ({a.outcome}) • {formatWib(a.createdAt)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </Card>
              ) : (
                <Card>
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    Pilih salah satu item inbox untuk melihat detail, mengubah status, atau mengonversi menjadi task.
                  </p>
                </Card>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* APPROVAL CENTER */
        <div className="space-y-6">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {(['pending', 'approved', 'rejected', 'all'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setApprovalFilter(f)}
                    className={`min-h-11 px-4 rounded-[var(--radius-small)] text-sm font-medium transition-colors ${
                      approvalFilter === f
                        ? 'bg-[var(--color-brand)] text-white'
                        : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    {f === 'all' ? 'Semua' : f}
                  </button>
                ))}
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)]">
                <ShieldCheck className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
                Validasi hash &amp; expiry dilakukan di backend
              </span>
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 space-y-3">
              {approvals.length === 0 ? (
                <EmptyState
                  icon={<ShieldCheck className="h-6 w-6" aria-hidden="true" />}
                  title="Tidak ada approval"
                  description="Semua permintaan persetujuan berisiko pada filter ini sudah selesai atau belum ada."
                />
              ) : (
                approvals.map((a) => (
                  <Card
                    key={a.id}
                    className={`cursor-pointer transition-colors ${
                      selectedApproval?.id === a.id ? 'ring-2 ring-[var(--color-brand)]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectApproval(a)}
                      className="w-full text-left space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--color-text-primary)]">{a.actionType}</span>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge tone={mapRiskTone(a.riskLevel)} label={`risk: ${a.riskLevel}`} />
                          <StatusBadge tone={mapApprovalStatusTone(a.status)} label={a.status} />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-secondary)]">
                        <span>Hash: {a.payloadHash.slice(0, 12)}...</span>
                        {!a.hashValid && <StatusBadge tone="danger" label="Hash Mismatch" />}
                        {a.isExpired && <StatusBadge tone="danger" label="Expired" />}
                      </div>
                    </button>
                  </Card>
                ))
              )}
            </div>

            <div className="lg:col-span-6">
              {selectedApproval ? (
                <Card className="space-y-4">
                  <CardHeader
                    title={selectedApproval.actionType}
                    subtitle={`ID: ${selectedApproval.id.slice(0, 8)} • Risk: ${selectedApproval.riskLevel}`}
                    action={<StatusBadge tone={mapApprovalStatusTone(selectedApproval.status)} label={selectedApproval.status} />}
                  />

                  <div className="flex flex-wrap gap-2">
                    <StatusBadge
                      tone={selectedApproval.hashValid ? 'success' : 'danger'}
                      label={selectedApproval.hashValid ? 'Payload Hash Valid' : 'Payload Hash Tampered'}
                    />
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--color-text-secondary)]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      Kedaluwarsa: {formatWib(selectedApproval.expiresAt)}
                    </span>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-[var(--color-text-secondary)] mb-1">
                      Immutable Payload Preview (SHA-256: {selectedApproval.payloadHash.slice(0, 16)}...)
                    </p>
                    <pre className="p-3 rounded-[var(--radius-small)] bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs overflow-x-auto">
                      {JSON.stringify(selectedApproval.payload, null, 2)}
                    </pre>
                  </div>

                  {selectedApproval.status === 'pending' && (
                    <div className="space-y-3 pt-3 border-t border-[var(--color-border)]">
                      {(!selectedApproval.hashValid || selectedApproval.isExpired) && (
                        <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-danger)]">
                          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Permintaan ini kedaluwarsa atau payload berubah; backend akan menolak eksekusi.</span>
                        </div>
                      )}
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Alasan penolakan (opsional jika Reject)..."
                        aria-label="Alasan penolakan"
                        className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Button
                          variant="primary"
                          size="md"
                          disabled={decidingId === selectedApproval.id}
                          onClick={() => handleApprovalDecision(selectedApproval.id, 'approve')}
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          <span>Approve (One-Time)</span>
                        </Button>
                        <Button
                          variant="secondary"
                          size="md"
                          disabled={decidingId === selectedApproval.id}
                          onClick={() => handleApprovalDecision(selectedApproval.id, 'reject')}
                          className="text-[var(--color-danger)] border-[var(--color-danger)]"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                          <span>Reject</span>
                        </Button>
                      </div>
                    </div>
                  )}

                  {approvalNotice && (
                    <p role="status" className="text-xs font-medium text-[var(--color-brand)]">
                      {approvalNotice}
                    </p>
                  )}

                  {selectedApproval.auditTrail && selectedApproval.auditTrail.length > 0 && (
                    <div className="pt-3 border-t border-[var(--color-border)] space-y-1.5">
                      <p className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wide">
                        Audit Trail
                      </p>
                      <ul className="space-y-1 text-xs text-[var(--color-text-secondary)]">
                        {selectedApproval.auditTrail.map((a) => (
                          <li key={a.id}>
                            [{a.actorType}] {a.actionType} ({a.outcome}) • {formatWib(a.createdAt)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </Card>
              ) : (
                <Card>
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    Pilih salah satu approval request untuk memeriksa payload immutable, hash SHA-256, expiry, dan audit trail.
                  </p>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

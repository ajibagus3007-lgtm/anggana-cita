'use client';

import { useCallback, useEffect, useState } from 'react';
import { Play, RotateCcw, ShieldCheck, Workflow } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';

interface WorkflowItem {
  id: string;
  workflowKey: string;
  name: string;
  description: string | null;
  riskLevel: 'low' | 'medium' | 'high';
  enabled: boolean;
  source: string;
  lastExecution: ExecutionItem | null;
}

interface ExecutionItem {
  id: string;
  workflowId: string;
  triggerType: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'awaiting_approval';
  approvalRequestId: string | null;
  attemptNumber: number;
  maxRetries: number;
  errorMessage: string | null;
  createdAt: string;
}

interface AuditEntry {
  id: string;
  actionType: string;
  entityId: string | null;
  outcome: string;
  createdAt: string;
}

function mapExecTone(status: string): StatusTone {
  if (status === 'succeeded') return 'success';
  if (status === 'failed') return 'danger';
  if (status === 'awaiting_approval') return 'warning';
  return 'info';
}

function formatWib(iso: string) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso)) + ' WIB';
}

export function AutomationHubWorkspace() {
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [executions, setExecutions] = useState<ExecutionItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [selectedExec, setSelectedExec] = useState<ExecutionItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [wRes, eRes, aRes] = await Promise.all([
      fetch('/api/automations/workflows', { cache: 'no-store' }),
      fetch('/api/automations/executions', { cache: 'no-store' }),
      fetch('/api/automations/audit', { cache: 'no-store' }),
    ]);
    if (!wRes.ok || !eRes.ok) throw new Error('Gagal memuat Automation Hub.');
    setWorkflows((await wRes.json()).data || []);
    setExecutions((await eRes.json()).data || []);
    if (aRes.ok) setAuditLogs((await aRes.json()).data || []);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => loadAll())
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat otomasi.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  async function handleToggle(wf: WorkflowItem) {
    setNotice(null);
    const res = await fetch(`/api/automations/workflows/${wf.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !wf.enabled }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setNotice(json.message || 'Gagal mengubah status workflow.');
      return;
    }
    await loadAll();
  }

  async function handleTrigger(wf: WorkflowItem) {
    setNotice(null);
    const res = await fetch(`/api/automations/workflows/${wf.id}/trigger`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: { triggeredFrom: 'dashboard' } }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 202 && json.approvalRequest) {
      setNotice(`Workflow berisiko tinggi membutuhkan approval [${json.approvalRequest.id.slice(0, 8)}] di Inbox & Approval.`);
    } else if (!res.ok) {
      setNotice(json.message || json.errorMessage || 'Eksekusi gagal.');
    } else {
      setNotice(`Workflow ${wf.name} dieksekusi (${json.status}).`);
    }
    await loadAll();
  }

  async function handleRetry(exec: ExecutionItem) {
    setNotice(null);
    const res = await fetch(`/api/automations/executions/${exec.id}/retry`, { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setNotice(json.message || 'Retry ditolak.');
      return;
    }
    setNotice(`Retry berhasil (attempt ${json.attemptNumber}).`);
    await loadAll();
  }

  if (error) {
    return (
      <ErrorState
        description={error}
        action={<Button size="sm" variant="secondary" onClick={() => loadAll()}>Coba Lagi</Button>}
      />
    );
  }
  if (loading) return <LoadingState message="Memuat Automation Hub & riwayat eksekusi..." />;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-bold text-[var(--color-text-primary)]">
              Automation Control Center
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">
              Inventaris workflow n8n lokal, pemicu manual aman, retry terbatas, dan audit log eksekusi.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-secondary)]">
            <ShieldCheck className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
            High-risk workflow wajib Approval Engine
          </span>
        </div>
        {notice && (
          <p role="status" className="mt-3 pt-3 border-t border-[var(--color-border)] text-xs font-medium text-[var(--color-brand)]">
            {notice}
          </p>
        )}
      </Card>

      {/* Workflow Inventory */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {workflows.length === 0 ? (
          <EmptyState
            icon={<Workflow className="h-6 w-6" aria-hidden="true" />}
            title="Belum ada workflow"
            description="Workflow n8n lokal akan tampil di sini."
          />
        ) : (
          workflows.map((wf) => (
            <Card key={wf.id} className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[var(--color-text-primary)]">{wf.name}</h3>
                  <p className="text-xs text-[var(--color-text-secondary)]">{wf.workflowKey} • {wf.source}</p>
                </div>
                <div className="flex gap-1.5">
                  <StatusBadge tone={wf.riskLevel === 'high' ? 'danger' : 'info'} label={`risk: ${wf.riskLevel}`} />
                  <StatusBadge tone={wf.enabled ? 'success' : 'neutral'} label={wf.enabled ? 'enabled' : 'disabled'} />
                </div>
              </div>
              {wf.description && (
                <p className="text-sm text-[var(--color-text-secondary)]">{wf.description}</p>
              )}
              <div className="pt-3 border-t border-[var(--color-border)] flex flex-wrap items-center justify-between gap-2">
                <Button size="sm" variant="secondary" onClick={() => handleToggle(wf)}>
                  {wf.enabled ? 'Nonaktifkan' : 'Aktifkan'}
                </Button>
                <Button size="sm" variant="primary" disabled={!wf.enabled} onClick={() => handleTrigger(wf)}>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Trigger Manual</span>
                </Button>
              </div>
            </Card>
          ))
        )}
      </div>

      {/* Executions & Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card className="lg:col-span-7 space-y-3">
          <CardHeader title="Execution History" subtitle={`${executions.length} eksekusi terakhir`} />
          {executions.length === 0 ? (
            <p className="text-sm text-[var(--color-text-secondary)]">Belum ada riwayat eksekusi manual.</p>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {executions.map((ex) => (
                <li key={ex.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedExec(ex)}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-sm font-medium text-[var(--color-text-primary)]">
                      {ex.triggerType} • Attempt {ex.attemptNumber}/{ex.maxRetries + 1}
                    </p>
                    <p className="text-xs text-[var(--color-text-secondary)]">
                      {formatWib(ex.createdAt)} {ex.errorMessage ? `• ${ex.errorMessage}` : ''}
                    </p>
                  </button>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={mapExecTone(ex.status)} label={ex.status} />
                    {ex.status === 'failed' && ex.attemptNumber <= ex.maxRetries && (
                      <Button size="sm" variant="secondary" onClick={() => handleRetry(ex)}>
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Retry</span>
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-5 space-y-3">
          <CardHeader
            title={selectedExec ? `Detail Eksekusi ${selectedExec.id.slice(0, 8)}` : 'Audit Log Otomasi'}
            subtitle={selectedExec ? `Status: ${selectedExec.status}` : 'Catatan kontrol & pemicu'}
          />
          {selectedExec ? (
            <div className="space-y-2 text-xs">
              <p><strong>Execution ID:</strong> {selectedExec.id}</p>
              <p><strong>Trigger:</strong> {selectedExec.triggerType}</p>
              {selectedExec.approvalRequestId && (
                <p><strong>Approval ID:</strong> {selectedExec.approvalRequestId}</p>
              )}
              {selectedExec.errorMessage && (
                <p className="text-[var(--color-danger)]"><strong>Error:</strong> {selectedExec.errorMessage}</p>
              )}
              <Button size="sm" variant="secondary" onClick={() => setSelectedExec(null)}>Tutup Detail</Button>
            </div>
          ) : auditLogs.length === 0 ? (
            <p className="text-sm text-[var(--color-text-secondary)]">Belum ada audit log otomasi.</p>
          ) : (
            <ul className="divide-y divide-[var(--color-border)] text-xs">
              {auditLogs.slice(0, 10).map((a) => (
                <li key={a.id} className="py-2 flex items-center justify-between gap-2">
                  <span>{a.actionType}</span>
                  <StatusBadge tone="info" label={a.outcome} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

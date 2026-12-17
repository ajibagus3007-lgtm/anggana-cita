'use client';

import { useCallback, useEffect, useState } from 'react';
import { Activity, HeartPulse, RefreshCw, Send } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';

interface ComponentMetric {
  status: string;
  checkedAt: string;
  source: string;
  uptimeSeconds?: number;
  memoryRssMb?: number;
  sizeMb?: number | null;
  integrity?: string;
  pendingQueue?: number | null;
  routingMode?: string;
  budget?: {
    month: string;
    totalSpentIdr: number;
    monthlyBudgetIdr: number;
    operationalCapIdr: number;
    warnings: string[];
  } | null;
  freeGb?: number | null;
  totalGb?: number | null;
  lastBackupAt?: string | null;
  lastRestoreAt?: string | null;
  count?: number;
  note?: string;
}

interface SystemMonitorPayload {
  checkedAt: string;
  uptimeSeconds: number;
  lastHeartbeatAt: string | null;
  errorHistory: { id: string; component: string; severity: string; message: string; created_at: string }[];
  components: Record<string, ComponentMetric>;
}

function mapStatusTone(status: string): StatusTone {
  if (status === 'healthy') return 'success';
  if (status === 'warning' || status === 'degraded' || status === 'disconnected') return 'warning';
  if (status === 'critical' || status === 'offline') return 'danger';
  return 'neutral';
}

function formatWib(iso: string | null | undefined) {
  if (!iso) return 'Belum tercatat';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Belum tercatat';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d) + ' WIB';
}

export function SystemMonitorWorkspace() {
  const [data, setData] = useState<SystemMonitorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    const res = await fetch('/api/system/status', { cache: 'no-store' });
    if (!res.ok) throw new Error('Gagal membaca System Monitor.');
    setData(await res.json());
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => loadStatus())
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat status.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadStatus]);

  async function handleHeartbeat() {
    setNotice(null);
    const res = await fetch('/api/system/heartbeat', { method: 'POST' });
    if (res.ok) {
      setNotice('Heartbeat berhasil dicatat.');
      await loadStatus();
    }
  }

  async function handleSendAlert() {
    setNotice(null);
    const res = await fetch('/api/system/alert-telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `System Monitor Alert: Backend uptime ${data?.uptimeSeconds ?? 0}s, checkedAt ${data?.checkedAt ?? ''}`,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setNotice(res.ok ? 'Alert kesehatan dikirim ke Telegram.' : json.error || 'Gagal mengirim alert.');
  }

  if (error) {
    return (
      <ErrorState
        description={error}
        action={<Button size="sm" variant="secondary" onClick={() => loadStatus()}>Coba Lagi</Button>}
      />
    );
  }
  if (loading || !data) return <LoadingState message="Memeriksa kesehatan komponen lokal..." />;

  const entries = Object.entries(data.components);

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-bold text-[var(--color-text-primary)]">
              System Monitor &amp; Health
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">
              Uptime backend: {data.uptimeSeconds}s • Heartbeat terakhir: {formatWib(data.lastHeartbeatAt)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => loadStatus()}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </Button>
            <Button size="sm" variant="secondary" onClick={handleHeartbeat}>
              <HeartPulse className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Catat Heartbeat</span>
            </Button>
            <Button size="sm" variant="primary" onClick={handleSendAlert}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kirim Alert Telegram</span>
            </Button>
          </div>
        </div>
        {notice && (
          <p role="status" className="mt-3 pt-3 border-t border-[var(--color-border)] text-xs font-medium text-[var(--color-brand)]">
            {notice}
          </p>
        )}
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {entries.map(([key, comp]) => (
          <Card key={key} className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[var(--color-brand)]" aria-hidden="true" />
                <h3 className="text-sm font-bold text-[var(--color-text-primary)] capitalize">{key}</h3>
              </div>
              <StatusBadge tone={mapStatusTone(comp.status)} label={comp.status} />
            </div>

            <div className="text-xs text-[var(--color-text-secondary)] space-y-1">
              <p><strong>Sumber:</strong> {comp.source}</p>
              <p><strong>Diperiksa:</strong> {formatWib(comp.checkedAt)}</p>
              {comp.memoryRssMb !== undefined && <p>RAM RSS: {comp.memoryRssMb} MB</p>}
              {comp.sizeMb !== undefined && comp.sizeMb !== null && (
                <p>Ukuran DB: {comp.sizeMb} MB ({comp.integrity})</p>
              )}
              {comp.pendingQueue !== undefined && comp.pendingQueue !== null && (
                <p>Antrean Poller: {comp.pendingQueue}</p>
              )}
              {comp.freeGb !== undefined && comp.freeGb !== null && (
                <p>Disk Bebas: {comp.freeGb} GB / {comp.totalGb} GB</p>
              )}
              {comp.routingMode && <p>Routing AI: {comp.routingMode}</p>}
              {comp.budget && (
                <p>Anggaran ({comp.budget.month}): Rp{comp.budget.totalSpentIdr} / Rp{comp.budget.operationalCapIdr}</p>
              )}
              {comp.lastBackupAt !== undefined && (
                <>
                  <p>Backup terakhir: {formatWib(comp.lastBackupAt)}</p>
                  <p>Restore drill: {formatWib(comp.lastRestoreAt)}</p>
                </>
              )}
              {comp.count !== undefined && <p>Failed jobs: {comp.count}</p>}
              {comp.note && <p>{comp.note}</p>}
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Error History" subtitle="Log gangguan komponen terbaru (tanpa secret)" />
        {data.errorHistory.length === 0 ? (
          <p className="text-sm text-[var(--color-text-secondary)]">Tidak ada error sistem tercatat.</p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)] text-xs">
            {data.errorHistory.map((e) => (
              <li key={e.id} className="py-2 flex items-center justify-between gap-2">
                <span><strong>[{e.component}]</strong> {e.message}</span>
                <span className="text-[var(--color-text-secondary)] shrink-0">{formatWib(e.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

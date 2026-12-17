'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, HardDrive, RefreshCw, ShieldCheck } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';

interface BackupEntry {
  name: string;
  path: string;
  manifestVerified: boolean;
  fileCount: number;
}

interface BackupState {
  backupRoot: string;
  backups: BackupEntry[];
  lastBackup: { timestamp: string; destination?: string } | null;
  lastRestoreDrill: { timestamp: string; backupName?: string } | null;
  retentionKeep: number;
}

function formatWib(iso: string | null | undefined) {
  if (!iso) return 'Belum tercatat';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso)) + ' WIB';
}

export function StorageBackupWorkspace() {
  const [data, setData] = useState<BackupState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadBackups = useCallback(async () => {
    const res = await fetch('/api/storage/backups', { cache: 'no-store' });
    if (!res.ok) throw new Error('Gagal memuat status Storage & Backup.');
    setData(await res.json());
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => loadBackups())
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadBackups]);

  async function handleBackup() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/storage/backup', { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Backup gagal.');
      setNotice(`Backup snapshot berhasil dibuat di ${json.destination}`);
      await loadBackups();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Backup gagal.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreDrill() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/storage/restore-drill', { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Restore drill gagal.');
      setNotice(`Restore drill LULUS untuk ${json.backupName}`);
      await loadBackups();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Restore drill gagal.');
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <ErrorState
        description={error}
        action={<Button size="sm" variant="secondary" onClick={() => loadBackups()}>Coba Lagi</Button>}
      />
    );
  }
  if (loading || !data) return <LoadingState message="Memuat Storage & Backup Manager..." />;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-bold text-[var(--color-text-primary)]">
              Storage &amp; Backup Manager
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">
              Snapshot SQLite konsisten (VACUUM INTO), SHA-256 manifest, &amp; retensi {data.retentionKeep} backup terakhir.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="md" variant="secondary" disabled={busy} onClick={handleRestoreDrill}>
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Restore Drill</span>
            </Button>
            <Button size="md" variant="primary" disabled={busy} onClick={handleBackup}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>{busy ? 'Memproses...' : 'Jalankan Backup'}</span>
            </Button>
          </div>
        </div>
        {notice && (
          <p role="status" className="mt-3 pt-3 border-t border-[var(--color-border)] text-xs font-medium text-[var(--color-brand)]">
            {notice}
          </p>
        )}
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader title="Status Backup & Restore" subtitle={`Lokasi: ${data.backupRoot}`} />
          <div className="space-y-2 text-sm">
            <p>Backup terakhir: <strong>{formatWib(data.lastBackup?.timestamp)}</strong></p>
            <p>Restore drill terakhir: <strong>{formatWib(data.lastRestoreDrill?.timestamp)}</strong></p>
            <p className="text-xs text-[var(--color-text-secondary)]">
              Encryption keys tidak pernah disimpan bersama backup tanpa redaksi/proteksi terpisah.
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader title="Google Drive Sync" subtitle="OAuth & permission check" />
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-[var(--color-text-secondary)]">Status sinkronisasi cloud</span>
            <StatusBadge tone="warning" label="disconnected" />
          </div>
          <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
            Hanya diaktifkan setelah kredensial dan izin Google Drive diverifikasi oleh owner.
          </p>
        </Card>
      </div>

      <Card>
        <CardHeader title="Riwayat Backup Lokal" subtitle={`${data.backups.length} snapshot tersedia`} />
        {data.backups.length === 0 ? (
          <p className="text-sm text-[var(--color-text-secondary)]">
            Belum ada snapshot backup di {data.backupRoot}. Klik &ldquo;Jalankan Backup&rdquo; untuk membuat snapshot pertama.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)]">
            {data.backups.map((b) => (
              <li key={b.name} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <HardDrive className="h-4 w-4 text-[var(--color-brand)] shrink-0" aria-hidden="true" />
                  <span className="font-medium truncate">{b.name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--color-text-secondary)]">{b.fileCount} file</span>
                  <StatusBadge
                    tone={b.manifestVerified ? 'success' : 'warning'}
                    label={b.manifestVerified ? 'SHA-256 Verified' : 'Unverified'}
                  />
                  {b.manifestVerified && <CheckCircle2 className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { HeartHandshake, Lock, Plus, ShieldOff } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';

interface FamilyRecordItem {
  id: string;
  memberName: string;
  relation: string;
  notes: string;
  aiEligible: boolean;
  createdAt: string;
}

export function FamilyCompassWorkspace() {
  const [items, setItems] = useState<FamilyRecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [memberName, setMemberName] = useState('');
  const [relation, setRelation] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadRecords = useCallback(async () => {
    const res = await fetch('/api/family-compass', { cache: 'no-store' });
    if (!res.ok) throw new Error('Gagal memuat Family Compass.');
    const json = await res.json();
    setItems(json.data || []);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => loadRecords())
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadRecords]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/family-compass', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberName, relation, notes }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Gagal menyimpan catatan keluarga.');
      setMemberName('');
      setRelation('');
      setNotes('');
      await loadRecords();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSubmitting(false);
    }
  }

  if (error) return <ErrorState description={error} />;
  if (loading) return <LoadingState message="Memuat Family Compass terenkripsi..." />;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-bold text-[var(--color-text-primary)]">
              Family Compass
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">
              Catatan keluarga terenkripsi AES-256-GCM. Terisolasi penuh dari konteks AI.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusBadge tone="danger" label="AI Access: OFF" />
            <StatusBadge tone="success" label="AES-256-GCM" />
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Tambah Catatan Keluarga" subtitle="Dienkripsi di server dengan APP_DATA_ENCRYPTION_KEY" />
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input
              type="text"
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              placeholder="Nama anggota keluarga"
              aria-label="Nama anggota keluarga"
              required
              className="min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
            />
            <input
              type="text"
              value={relation}
              onChange={(e) => setRelation(e.target.value)}
              placeholder="Hubungan (misal: Pasangan, Anak, Orang Tua)"
              aria-label="Hubungan"
              required
              className="min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
            />
          </div>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Catatan privat terenkripsi..."
            aria-label="Catatan privat"
            required
            className="w-full px-3.5 py-2.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
          />
          {formError && <p role="alert" className="text-xs text-[var(--color-danger)]">{formError}</p>}
          <Button type="submit" variant="primary" disabled={submitting}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Mengenkripsi...' : 'Simpan Terenkripsi'}</span>
          </Button>
        </form>
      </Card>

      {items.length === 0 ? (
        <EmptyState
          icon={<HeartHandshake className="h-6 w-6" aria-hidden="true" />}
          title="Belum ada catatan keluarga"
          description="Data yang disimpan di sini dienkripsi AES-256-GCM dan tidak pernah dikirim ke AI."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((item) => (
            <Card key={item.id} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm">{item.memberName} ({item.relation})</span>
                <span className="inline-flex items-center gap-1 text-xs text-[var(--color-text-secondary)]">
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </div>
              <p className="text-sm text-[var(--color-text-secondary)] whitespace-pre-wrap">{item.notes}</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

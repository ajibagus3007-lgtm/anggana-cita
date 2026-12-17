import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card, CardHeader } from './Card';
import { StatusBadge } from './StatusBadge';
import { EmptyState } from './StateViews';
import { Button } from './Button';

export function ModulePlaceholder({
  title,
  subtitle,
  stageLabel,
  description,
  icon,
  nextNotes,
}: {
  title: string;
  subtitle: string;
  stageLabel: string;
  description: string;
  icon: ReactNode;
  nextNotes: string[];
}) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title={title}
          subtitle={subtitle}
          action={<StatusBadge tone="info" label={stageLabel} />}
        />
        <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
          {description}
        </p>
      </Card>

      <EmptyState
        icon={icon}
        title="Modul belum terhubung ke data langsung"
        description="Sesuai rencana Stage 1, kerangka navigasi dan layout sudah siap. Data nyata akan disambungkan pada tahap berikutnya setelah autentikasi dan persistensi selesai."
        action={
          <Link href="/">
            <Button variant="secondary" size="sm">
              Kembali ke Home
            </Button>
          </Link>
        }
      />

      <Card variant="soft">
        <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-2">
          Cakupan Tahap Implementasi Berikutnya
        </h3>
        <ul className="space-y-1.5 text-sm text-[var(--color-text-secondary)] list-disc pl-5">
          {nextNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

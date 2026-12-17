import type { ReactNode } from 'react';
import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import { Card } from './Card';

export function LoadingState({ message = 'Memuat tampilan...' }: { message?: string }) {
  return (
    <Card className="flex flex-col items-center justify-center py-12 text-center">
      <Loader2 className="h-7 w-7 animate-spin text-[var(--color-brand)] mb-3" aria-hidden="true" />
      <p className="text-sm font-medium text-[var(--color-text-primary)]">{message}</p>
      <p className="text-xs text-[var(--color-text-secondary)] mt-1">
        Menyiapkan ruang kerja Anggana Cita.
      </p>
    </Card>
  );
}

export function EmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center justify-center py-10 text-center">
      <div className="h-12 w-12 rounded-[var(--radius-medium)] bg-[var(--color-surface-soft)] text-[var(--color-brand)] flex items-center justify-center mb-3">
        {icon ?? <Inbox className="h-6 w-6" aria-hidden="true" />}
      </div>
      <h3 className="text-base font-semibold text-[var(--color-text-primary)]">{title}</h3>
      <p className="text-sm text-[var(--color-text-secondary)] max-w-md mt-1">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}

export function ErrorState({
  title = 'Terjadi gangguan tampilan',
  description,
  action,
}: {
  title?: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center justify-center py-10 text-center border-[#F3C2CA]">
      <div className="h-12 w-12 rounded-[var(--radius-medium)] bg-[#FCECEF] text-[var(--color-danger)] flex items-center justify-center mb-3">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-[var(--color-text-primary)]">{title}</h3>
      <p className="text-sm text-[var(--color-text-secondary)] max-w-md mt-1">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}

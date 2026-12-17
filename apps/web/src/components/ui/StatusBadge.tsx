import { AlertCircle, CheckCircle2, Clock, Info, XCircle } from 'lucide-react';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_MAP: Record<
  StatusTone,
  { bg: string; text: string; Icon: typeof Info }
> = {
  success: {
    bg: 'bg-[#E9F7F1] border-[#BFE8D7]',
    text: 'text-[var(--color-success)]',
    Icon: CheckCircle2,
  },
  warning: {
    bg: 'bg-[#FFF4E5] border-[#F6D7AD]',
    text: 'text-[var(--color-warning)]',
    Icon: Clock,
  },
  danger: {
    bg: 'bg-[#FCECEF] border-[#F3C2CA]',
    text: 'text-[var(--color-danger)]',
    Icon: XCircle,
  },
  info: {
    bg: 'bg-[var(--color-surface-soft)] border-[#D9D4F5]',
    text: 'text-[var(--color-brand)]',
    Icon: Info,
  },
  neutral: {
    bg: 'bg-[var(--color-background)] border-[var(--color-border)]',
    text: 'text-[var(--color-text-secondary)]',
    Icon: AlertCircle,
  },
};

export function StatusBadge({
  tone = 'neutral',
  label,
}: {
  tone?: StatusTone;
  label: string;
}) {
  const { bg, text, Icon } = TONE_MAP[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border rounded-[var(--radius-pill)] whitespace-nowrap ${bg} ${text}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

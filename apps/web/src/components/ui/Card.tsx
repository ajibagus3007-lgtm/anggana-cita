import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  variant?: 'default' | 'soft' | 'interactive';
  className?: string;
}

export function Card({ children, variant = 'default', className = '' }: CardProps) {
  const base = 'rounded-[var(--radius-large)] border border-[var(--color-border)] p-5 md:p-6';
  const variants = {
    default: 'bg-[var(--color-surface)] shadow-[var(--shadow-card)]',
    soft: 'bg-[var(--color-surface-soft)]',
    interactive:
      'bg-[var(--color-surface)] shadow-[var(--shadow-card)] transition-transform duration-[var(--motion-normal)] hover:-translate-y-0.5',
  };

  return <section className={`${base} ${variants[variant]} ${className}`}>{children}</section>;
}

export function CardHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h2 className="text-base md:text-lg font-semibold text-[var(--color-text-primary)] truncate">
          {title}
        </h2>
        {subtitle && (
          <p className="text-sm text-[var(--color-text-secondary)] mt-0.5">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

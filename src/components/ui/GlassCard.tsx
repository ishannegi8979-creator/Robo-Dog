import React from 'react';
import { cn } from '@/lib/utils';

interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  strong?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

export const GlassCard: React.FC<GlassCardProps> = ({
  children,
  strong = false,
  padding = 'md',
  className,
  ...props
}) => {
  const pad =
    padding === 'none'
      ? 'p-0'
      : padding === 'sm'
        ? 'p-3.5'
        : padding === 'lg'
          ? 'p-6 sm:p-7'
          : 'p-5';

  return (
    <div
      className={cn(
        strong ? 'glass-panel-strong' : 'glass-panel',
        'glass-edge-highlight rounded-2xl',
        pad,
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
};

export const SectionHeader: React.FC<{
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ eyebrow, title, description, action }) => (
  <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div>
      {eyebrow && (
        <p className="font-mono-tech mb-1 text-[11px] uppercase tracking-[0.22em] text-[var(--accent-amber)]">
          {eyebrow}
        </p>
      )}
      <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
        {title}
      </h1>
      {description && (
        <p className="mt-1.5 max-w-2xl text-sm text-[var(--text-secondary)]">{description}</p>
      )}
    </div>
    {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
  </div>
);

export const ModeBadge: React.FC<{
  label: string;
  tone: 'ok' | 'warn' | 'danger' | 'sim' | 'neutral';
  icon?: React.ReactNode;
}> = ({ label, tone, icon }) => {
  const cls =
    tone === 'ok'
      ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok)] border-[var(--status-ok)]/30'
      : tone === 'warn'
        ? 'bg-[var(--status-warn-bg)] text-[var(--status-warn)] border-[var(--status-warn)]/30'
        : tone === 'danger'
          ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger)] border-[var(--status-danger)]/35'
          : tone === 'sim'
            ? 'bg-[var(--status-sim-bg)] text-[var(--accent-amber)] border-[var(--accent-amber)]/30'
            : 'bg-white/5 text-[var(--text-secondary)] border-[var(--glass-border)]';

  return (
    <span
      className={cn(
        'font-mono-tech inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.14em]',
        cls,
      )}
    >
      {icon}
      {label}
    </span>
  );
};

import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

export const ShinyMetallicText: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <span className={cn('shiny-metallic inline-block', className)}>{children}</span>
);

export const BlurReveal: React.FC<{
  children: React.ReactNode;
  delay?: number;
  className?: string;
}> = ({ children, delay = 0, className }) => (
  <motion.div
    initial={{ opacity: 0, y: 14 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.45, delay, ease: [0.22, 1, 0.36, 1] }}
    className={className}
  >
    {children}
  </motion.div>
);

export const StatusPulse: React.FC<{
  color: 'ok' | 'warn' | 'danger' | 'sim' | 'muted';
  active?: boolean;
  className?: string;
}> = ({ color, active = true, className }) => {
  const bg =
    color === 'ok'
      ? 'bg-[var(--status-ok)]'
      : color === 'warn'
        ? 'bg-[var(--status-warn)]'
        : color === 'danger'
          ? 'bg-[var(--status-danger)]'
          : color === 'sim'
            ? 'bg-[var(--accent-amber)]'
            : 'bg-[var(--text-muted)]';

  return (
    <span className={cn('relative inline-flex h-2.5 w-2.5 shrink-0 items-center justify-center', className)}>
      {active && color !== 'muted' && (
        <span className={cn('animate-pulse-ring absolute inline-flex h-full w-full rounded-full opacity-75', bg)} />
      )}
      <span className={cn('relative inline-flex h-2 w-2 rounded-full', bg)} />
    </span>
  );
};

export const MetallicButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'glass' | 'danger';
  }
> = ({ variant = 'primary', className, children, ...props }) => {
  const styles =
    variant === 'primary'
      ? 'metallic-fill text-[#12100d] font-semibold shadow-[0_10px_28px_-10px_rgba(212,155,75,0.55)] hover:brightness-110 active:scale-[0.98]'
      : variant === 'danger'
        ? 'bg-[var(--status-danger)] text-white font-semibold shadow-[0_10px_28px_-10px_rgba(228,92,82,0.6)] hover:brightness-110 active:scale-[0.98]'
        : 'glass-subtle text-[var(--text-primary)] hover:border-[var(--glass-border-strong)] hover:bg-white/10 active:scale-[0.98]';

  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm transition-all duration-200 disabled:pointer-events-none disabled:opacity-45 cursor-pointer',
        styles,
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
};

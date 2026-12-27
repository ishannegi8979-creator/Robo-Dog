import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useRobotStore } from '@/store/useRobotStore';

export const ToastContainer: React.FC = () => {
  const toasts = useRobotStore((s) => s.toasts);
  const dismiss = useRobotStore((s) => s.dismissToast);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-20 z-[80] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5 sm:bottom-5"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const icon =
            t.variant === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-[var(--status-ok)]" />
            ) : t.variant === 'warning' ? (
              <TriangleAlert className="h-4 w-4 text-[var(--status-warn)]" />
            ) : t.variant === 'error' ? (
              <AlertCircle className="h-4 w-4 text-[var(--status-danger)]" />
            ) : (
              <Info className="h-4 w-4 text-[var(--accent-amber)]" />
            );

          return (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, x: 24, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 28, scale: 0.96 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="glass-panel-strong pointer-events-auto flex items-start gap-3 rounded-xl p-3.5"
            >
              <span className="mt-0.5 shrink-0">{icon}</span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[var(--text-primary)]">{t.title}</p>
                {t.description && (
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {t.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="rounded-md p-0.5 text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};

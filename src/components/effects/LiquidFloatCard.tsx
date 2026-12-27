import React, { useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface LiquidFloatCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  floatDelay?: number;
  floatDuration?: number;
  intensity?: 'subtle' | 'rich';
}

/**
 * Floating frosted glass card with GPU-accelerated levitation, internal morphing
 * amber/champagne liquid blobs, dual-speed sloshing meniscus wave paths, and
 * cursor-reactive caustic light sheen. Pauses float gracefully on hover.
 */
export const LiquidFloatCard: React.FC<LiquidFloatCardProps> = ({
  children,
  className,
  floatDelay = 0,
  floatDuration = 6.8,
  intensity = 'rich',
  ...rest
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState({ x: 50, y: 50, active: false });

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setCursor({
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100,
      active: true,
    });
  };

  const blobOpacity = intensity === 'rich' ? 'opacity-70 dark:opacity-55' : 'opacity-45 dark:opacity-35';

  return (
    <div
      style={
        {
          '--float-delay': `${floatDelay}s`,
          '--float-duration': `${floatDuration}s`,
        } as React.CSSProperties
      }
      className={cn(
        'liquid-float-card group relative h-full transition-transform duration-300 hover:-translate-y-1.5',
      )}
    >
      <div
        ref={ref}
        onMouseMove={onMove}
        onMouseEnter={() => setCursor((c) => ({ ...c, active: true }))}
        onMouseLeave={() => setCursor((c) => ({ ...c, active: false }))}
        className={cn(
          'glass-panel glass-edge-highlight relative h-full overflow-hidden rounded-3xl transition-all duration-300 group-hover:border-[var(--glass-border-strong)] group-hover:shadow-[0_30px_65px_-22px_rgba(196,122,31,0.34)]',
          className,
        )}
        {...rest}
      >
        {/* Internal morphing amber/champagne liquid chambers */}
        <div
          aria-hidden="true"
          className={cn('pointer-events-none absolute inset-0 overflow-hidden', blobOpacity)}
        >
          <div
            className="liquid-blob-a absolute -bottom-10 -left-8 h-36 w-40 blur-2xl"
            style={{
              background:
                'radial-gradient(circle at 40% 40%, rgba(226, 157, 67, 0.58), rgba(185, 147, 94, 0.25) 58%, transparent 78%)',
            }}
          />
          <div
            className="liquid-blob-b absolute -right-8 -bottom-12 h-32 w-44 blur-2xl"
            style={{
              background:
                'radial-gradient(circle at 60% 40%, rgba(201, 169, 126, 0.5), rgba(142, 98, 52, 0.26) 60%, transparent 80%)',
            }}
          />
        </div>

        {/* Dual-speed rolling liquid wave meniscus anchored inside bottom of glass */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-16 overflow-hidden opacity-65 dark:opacity-55"
        >
          <div className="liquid-wave-track-a absolute bottom-0 left-0 flex h-full w-[200%]">
            <svg viewBox="0 0 800 80" preserveAspectRatio="none" className="h-full w-1/2">
              <path
                d="M0,42 C110,18 220,66 400,40 C580,14 690,64 800,42 L800,80 L0,80 Z"
                fill="url(#liqGradA)"
              />
              <defs>
                <linearGradient id="liqGradA" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(226,157,67,0.34)" />
                  <stop offset="100%" stopColor="rgba(185,147,94,0.08)" />
                </linearGradient>
              </defs>
            </svg>
            <svg viewBox="0 0 800 80" preserveAspectRatio="none" className="h-full w-1/2">
              <path
                d="M0,42 C110,18 220,66 400,40 C580,14 690,64 800,42 L800,80 L0,80 Z"
                fill="url(#liqGradA2)"
              />
              <defs>
                <linearGradient id="liqGradA2" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(226,157,67,0.34)" />
                  <stop offset="100%" stopColor="rgba(185,147,94,0.08)" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div className="liquid-wave-track-b absolute bottom-0 left-0 flex h-full w-[200%]">
            <svg viewBox="0 0 800 80" preserveAspectRatio="none" className="h-full w-1/2">
              <path
                d="M0,50 C140,70 280,22 400,48 C520,74 660,26 800,50 L800,80 L0,80 Z"
                fill="rgba(224,202,166,0.16)"
              />
            </svg>
            <svg viewBox="0 0 800 80" preserveAspectRatio="none" className="h-full w-1/2">
              <path
                d="M0,50 C140,70 280,22 400,48 C520,74 660,26 800,50 L800,80 L0,80 Z"
                fill="rgba(224,202,166,0.16)"
              />
            </svg>
          </div>
          {/* Glossy liquid meniscus crest highlight */}
          <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#e29d43]/50 to-transparent" />
        </div>

        {/* Cursor-reactive liquid ripple sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-px rounded-3xl transition-opacity duration-300"
          style={{
            opacity: cursor.active ? 1 : 0,
            background: `radial-gradient(280px circle at ${cursor.x}% ${cursor.y}%, rgba(226, 157, 67, 0.22), rgba(224, 202, 166, 0.08) 40%, transparent 72%)`,
          }}
        />

        {/* Specular top glass edge reflection */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent opacity-70"
        />

        <div className="relative z-10 h-full">{children}</div>
      </div>
    </div>
  );
};

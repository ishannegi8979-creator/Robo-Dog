import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useThemeStore } from '@/store/useThemeStore';

const SNOWFLAKES = [
  { left: 16, size: 2.2, delay: 0.0, dur: 1.4, alt: false },
  { left: 28, size: 1.7, delay: 0.15, dur: 1.6, alt: true },
  { left: 38, size: 2.6, delay: 0.05, dur: 1.35, alt: false },
  { left: 50, size: 1.8, delay: 0.25, dur: 1.7, alt: true },
  { left: 60, size: 2.4, delay: 0.1, dur: 1.45, alt: false },
  { left: 72, size: 1.6, delay: 0.3, dur: 1.55, alt: true },
  { left: 22, size: 1.9, delay: 0.4, dur: 1.5, alt: true },
  { left: 45, size: 2.1, delay: 0.35, dur: 1.6, alt: false },
  { left: 66, size: 2.0, delay: 0.22, dur: 1.3, alt: true },
  { left: 34, size: 1.4, delay: 0.5, dur: 1.65, alt: false },
];

interface SnowGlobeToggleProps {
  compact?: boolean;
  showLabel?: boolean;
}

/**
 * Custom miniature snow globe theme switcher.
 * Houses a tiny quadruped silhouette inside a glass dome with a bronze pedestal.
 * Clicking tilts/shakes the globe and triggers swirling snow particles while
 * smoothly transitioning between Obsidian Dark Mode and Ivory Light Mode.
 */
export const SnowGlobeToggle: React.FC<SnowGlobeToggleProps> = ({
  compact = false,
  showLabel = true,
}) => {
  const theme = useThemeStore((s) => s.theme);
  const snowBurstId = useThemeStore((s) => s.snowBurstId);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const reducedMotion = useThemeStore((s) => s.reducedMotion);
  const [shaking, setShaking] = useState(false);

  useEffect(() => {
    if (snowBurstId === 0 || reducedMotion) return;
    setShaking(true);
    const t = window.setTimeout(() => setShaking(false), 1850);
    return () => window.clearTimeout(t);
  }, [snowBurstId, reducedMotion]);

  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      onMouseEnter={() => {
        if (!reducedMotion) setShaking(true);
      }}
      onMouseLeave={() => {
        if (snowBurstId === 0) setShaking(false);
      }}
      aria-label={`Switch to ${isDark ? 'light ivory' : 'dark obsidian'} theme`}
      title={`Theme: ${isDark ? 'Obsidian Dark' : 'Warm Ivory Light'} — click to shake globe`}
      className="group glass-subtle inline-flex items-center gap-2.5 rounded-2xl px-2.5 py-1.5 transition-all hover:border-[var(--glass-border-strong)] cursor-pointer"
    >
      {/* Miniature Snow Globe */}
      <motion.div
        key={snowBurstId}
        animate={
          reducedMotion
            ? {}
            : {
                rotate: shaking ? [0, -11, 10, -7, 4, 0] : 0,
                scale: shaking ? [1, 1.06, 1.02, 1] : 1,
              }
        }
        transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
        className={`relative shrink-0 ${compact ? 'h-9 w-9' : 'h-11 w-11'}`}
      >
        {/* Glass dome */}
        <div
          className="relative mx-auto overflow-hidden rounded-full border transition-all duration-500"
          style={{
            width: compact ? 30 : 36,
            height: compact ? 30 : 36,
            borderColor: isDark ? 'rgba(224,202,166,0.48)' : 'rgba(142,98,52,0.45)',
            background: isDark
              ? 'radial-gradient(circle at 32% 24%, rgba(255,244,218,0.22) 0%, rgba(26,30,39,0.92) 55%, rgba(10,11,15,0.98) 100%)'
              : 'radial-gradient(circle at 32% 24%, rgba(255,255,255,0.95) 0%, rgba(235,218,188,0.88) 58%, rgba(188,150,98,0.65) 100%)',
            boxShadow: isDark
              ? 'inset 0 2px 6px rgba(255,244,224,0.22), 0 0 14px rgba(226,157,67,0.24)'
              : 'inset 0 2px 6px rgba(255,255,255,0.9), 0 4px 10px rgba(108,76,38,0.22)',
          }}
        >
          {/* Celestial moon/sun inside dome */}
          <span
            className="absolute top-1.5 right-2 h-2 w-2 rounded-full transition-all duration-500"
            style={{
              background: isDark ? '#f2d399' : '#e29d43',
              boxShadow: isDark ? '0 0 8px rgba(242,211,153,0.9)' : '0 0 8px rgba(226,157,67,0.85)',
            }}
          />

          {/* Tiny quadruped silhouette inside the dome */}
          <svg
            viewBox="0 0 28 18"
            className="absolute bottom-[5px] left-1/2 -translate-x-1/2 transition-colors duration-500"
            style={{ width: compact ? 18 : 22, color: isDark ? '#e6cfa7' : '#3a2d1f' }}
          >
            <rect x="6" y="6" width="12" height="4.5" rx="1.5" fill="currentColor" />
            <path d="M18 7h3.5l1.5 1.5v2H18z" fill="currentColor" />
            <path d="M8 10.5 6.5 14l1 2M16 10.5 14.5 14l1 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>

          {/* Curved snow drift floor */}
          <div
            className="absolute inset-x-0 bottom-0 h-[7px] rounded-t-full transition-colors duration-500"
            style={{
              background: isDark
                ? 'linear-gradient(180deg, rgba(243,237,226,0.9) 0%, rgba(182,166,144,0.85) 100%)'
                : 'linear-gradient(180deg, #fffdf8 0%, #e4d4ba 100%)',
            }}
          />

          {/* Swirling snow particles */}
          <div className="pointer-events-none absolute inset-0">
            {SNOWFLAKES.map((f, idx) => (
              <span
                key={`${snowBurstId}-${idx}`}
                className="absolute rounded-full bg-white"
                style={{
                  left: `${f.left}%`,
                  top: '2px',
                  width: f.size,
                  height: f.size,
                  opacity: shaking ? 0.95 : 0.45,
                  boxShadow: '0 0 4px rgba(255,255,255,0.8)',
                  animation:
                    !reducedMotion && shaking
                      ? `${f.alt ? 'snow-swirl-b' : 'snow-swirl-a'} ${f.dur}s ease-in-out ${f.delay}s 1 forwards`
                      : 'none',
                  transform: shaking ? undefined : `translateY(${6 + (idx % 4) * 5}px)`,
                }}
              />
            ))}
          </div>

          {/* Specular glass reflection arc */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 left-1.5 h-3 w-1.5 rotate-25 rounded-full bg-white/55 blur-[0.4px]"
          />
        </div>

        {/* Champagne bronze pedestal base */}
        <div
          className="mx-auto -mt-[3px] h-[7px] rounded-b-md border-t transition-colors duration-500"
          style={{
            width: compact ? 22 : 28,
            borderColor: 'rgba(255,244,218,0.4)',
            background: isDark
              ? 'linear-gradient(90deg, #5e4323 0%, #c9a97e 45%, #8f6435 100%)'
              : 'linear-gradient(90deg, #6e4e2a 0%, #d4b07c 48%, #7d5930 100%)',
            boxShadow: '0 3px 6px rgba(0,0,0,0.35)',
          }}
        />
      </motion.div>

      {showLabel && (
        <div className="hidden pr-1 text-left sm:block">
          <p className="font-mono-tech text-[9px] uppercase tracking-[0.18em] text-[var(--text-muted)]">
            Theme
          </p>
          <p className="text-[11px] font-semibold text-[var(--text-primary)] leading-tight">
            {isDark ? 'Obsidian' : 'Ivory'}
          </p>
        </div>
      )}
    </button>
  );
};

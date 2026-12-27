import React, { useEffect, useRef } from 'react';
import { useThemeStore } from '@/store/useThemeStore';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
}

/**
 * Lightweight GPU-friendly ambient particle dust rendered on a single DPR-capped canvas.
 * Automatically pauses when reduced motion is enabled or tab is hidden.
 */
export const ParticlesField: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const theme = useThemeStore((s) => s.theme);
  const particles = useThemeStore((s) => s.particles);
  const reducedMotion = useThemeStore((s) => s.reducedMotion);

  useEffect(() => {
    if (particles === 'off' || reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const count = particles === 'medium' ? 42 : 20;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const items: Particle[] = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.18,
      vy: -0.08 - Math.random() * 0.22,
      r: 0.9 + Math.random() * 1.9,
      alpha: 0.16 + Math.random() * 0.34,
    }));

    const colorRgb = theme === 'dark' ? '226, 174, 102' : '142, 98, 52';
    let raf = 0;

    const render = () => {
      if (document.hidden) {
        raf = requestAnimationFrame(render);
        return;
      }
      ctx.clearRect(0, 0, width, height);
      for (const p of items) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.y < -8) {
          p.y = height + 8;
          p.x = Math.random() * width;
        }
        if (p.x < -8) p.x = width + 8;
        if (p.x > width + 8) p.x = -8;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${colorRgb}, ${p.alpha})`;
        ctx.fill();
      }
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [theme, particles, reducedMotion]);

  if (particles === 'off' || reducedMotion) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full opacity-75"
    />
  );
};

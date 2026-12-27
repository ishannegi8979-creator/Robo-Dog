import React, { useRef, useState } from 'react';
import type { MovementCommand } from '@/types/robot';
import { cn } from '@/lib/utils';

interface VirtualJoystickProps {
  disabled?: boolean;
  sensitivity: number;
  onVectorChange: (command: MovementCommand | null, magnitude: number) => void;
}

const RADIUS = 72;
const KNOB_RADIUS = 24;

export const VirtualJoystick: React.FC<VirtualJoystickProps> = ({
  disabled = false,
  sensitivity,
  onVectorChange,
}) => {
  const padRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const lastCmdRef = useRef<MovementCommand | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });

  const deadzone = Math.max(0.14, 0.34 - (sensitivity / 100) * 0.18);

  const resolveFromClient = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > RADIUS) {
      dx = (dx / dist) * RADIUS;
      dy = (dy / dist) * RADIUS;
    }
    const nx = dx / RADIUS;
    const ny = -dy / RADIUS; // +1 = forward
    const mag = Math.min(1, Math.hypot(nx, ny));
    setKnob({ x: dx, y: dy, active: true });

    let nextCmd: MovementCommand | null = null;
    if (mag >= deadzone) {
      if (Math.abs(ny) >= Math.abs(nx)) {
        nextCmd = ny > 0 ? 'forward' : 'backward';
      } else {
        nextCmd = nx < 0 ? 'turn_left' : 'turn_right';
      }
    }

    if (nextCmd !== lastCmdRef.current) {
      lastCmdRef.current = nextCmd;
      onVectorChange(nextCmd, mag);
    }
  };

  const resetStick = () => {
    if (!draggingRef.current && !knob.active) return;
    draggingRef.current = false;
    setKnob({ x: 0, y: 0, active: false });
    if (lastCmdRef.current !== null) {
      lastCmdRef.current = null;
      onVectorChange(null, 0);
    }
  };

  return (
    <div className="flex flex-col items-center">
      <div
        ref={padRef}
        role="application"
        aria-label="Virtual movement joystick"
        onPointerDown={(e) => {
          if (disabled) return;
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          resolveFromClient(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current || disabled) return;
          resolveFromClient(e.clientX, e.clientY);
        }}
        onPointerUp={resetStick}
        onPointerCancel={resetStick}
        onLostPointerCapture={resetStick}
        className={cn(
          'relative flex h-48 w-48 touch-none select-none items-center justify-center rounded-full border transition-all',
          disabled
            ? 'cursor-not-allowed border-[var(--glass-border)] opacity-45'
            : 'cursor-grab active:cursor-grabbing border-[var(--glass-border-strong)]',
        )}
        style={{
          background:
            'radial-gradient(circle at center, rgba(226,157,67,0.10) 0%, rgba(16,18,24,0.35) 68%, rgba(10,11,14,0.5) 100%)',
          boxShadow: 'inset 0 8px 28px rgba(0,0,0,0.45), 0 0 0 1px rgba(214,188,148,0.12)',
        }}
      >
        {/* Crosshair guides */}
        <span className="pointer-events-none absolute inset-x-6 h-px bg-[var(--glass-border)]" />
        <span className="pointer-events-none absolute inset-y-6 w-px bg-[var(--glass-border)]" />
        <span className="pointer-events-none h-24 w-24 rounded-full border border-dashed border-[var(--glass-border)]" />

        {/* Direction ticks */}
        <span className="font-mono-tech pointer-events-none absolute top-2.5 text-[10px] text-[var(--text-muted)]">FWD</span>
        <span className="font-mono-tech pointer-events-none absolute bottom-2.5 text-[10px] text-[var(--text-muted)]">REV</span>
        <span className="font-mono-tech pointer-events-none absolute left-2.5 text-[10px] text-[var(--text-muted)]">L</span>
        <span className="font-mono-tech pointer-events-none absolute right-2.5 text-[10px] text-[var(--text-muted)]">R</span>

        {/* Thumb knob */}
        <div
          className="pointer-events-none flex items-center justify-center rounded-full border border-[#f5e3c6]/50 transition-transform"
          style={{
            width: KNOB_RADIUS * 2,
            height: KNOB_RADIUS * 2,
            transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
            transitionDuration: knob.active ? '0ms' : '220ms',
            transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
            background: 'var(--metallic-gradient)',
            boxShadow: knob.active
              ? '0 0 0 8px rgba(226,157,67,0.22), 0 10px 24px rgba(0,0,0,0.5)'
              : '0 8px 20px rgba(0,0,0,0.45)',
          }}
        >
          <span className="h-3 w-3 rounded-full bg-[#15120e]/60" />
        </div>
      </div>
      <p className="font-mono-tech mt-3 text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
        {disabled ? 'Locked by E-Stop' : 'Drag & release to center-stop'}
      </p>
    </div>
  );
};

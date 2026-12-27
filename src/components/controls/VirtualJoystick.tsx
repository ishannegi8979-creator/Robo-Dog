import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { MovementCommand } from '@/types/robot';
import {
  evaluateJoystickVector,
  type JoystickCalibration,
} from '@/lib/joystickConfig';
import { cn, movementLabel } from '@/lib/utils';

interface VirtualJoystickProps {
  disabled?: boolean;
  sensitivity: number;
  calibration: JoystickCalibration;
  onVectorChange: (command: MovementCommand | null, effectiveMag: number) => void;
  onLiveSample?: (sample: { x: number; y: number; mag: number; sector: MovementCommand | null }) => void;
}

const PAD_SIZE = 200;
const MAX_TRAVEL = 72;
const KNOB_RADIUS = 24;

export const VirtualJoystick: React.FC<VirtualJoystickProps> = ({
  disabled = false,
  sensitivity,
  calibration,
  onVectorChange,
  onLiveSample,
}) => {
  const padRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const lastEmitRef = useRef<{ cmd: MovementCommand | null; magBucket: number }>({
    cmd: null,
    magBucket: 0,
  });

  const [knob, setKnob] = useState({
    px: 0,
    py: 0,
    nx: 0,
    ny: 0,
    effectiveMag: 0,
    sector: null as MovementCommand | null,
    active: false,
  });

  const resetStick = useCallback(() => {
    draggingRef.current = false;
    activePointerIdRef.current = null;
    setKnob({
      px: 0,
      py: 0,
      nx: 0,
      ny: 0,
      effectiveMag: 0,
      sector: null,
      active: false,
    });
    onLiveSample?.({ x: 0, y: 0, mag: 0, sector: null });
    if (lastEmitRef.current.cmd !== null || lastEmitRef.current.magBucket !== 0) {
      lastEmitRef.current = { cmd: null, magBucket: 0 };
      onVectorChange(null, 0);
    }
  }, [onLiveSample, onVectorChange]);

  // Immediately center stick if E-Stop activates or window loses focus / pointer releases anywhere
  useEffect(() => {
    if (disabled) resetStick();
  }, [disabled, resetStick]);

  useEffect(() => {
    const onGlobalRelease = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
      resetStick();
    };
    const onBlur = () => {
      if (draggingRef.current) resetStick();
    };
    window.addEventListener('pointerup', onGlobalRelease);
    window.addEventListener('pointercancel', onGlobalRelease);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerup', onGlobalRelease);
      window.removeEventListener('pointercancel', onGlobalRelease);
      window.removeEventListener('blur', onBlur);
    };
  }, [resetStick]);

  const resolveFromClient = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_TRAVEL) {
      dx = (dx / dist) * MAX_TRAVEL;
      dy = (dy / dist) * MAX_TRAVEL;
    }

    const rawNx = dx / MAX_TRAVEL;
    const rawNy = -dy / MAX_TRAVEL; // +1 = forward (up)
    const evaluated = evaluateJoystickVector(rawNx, rawNy, sensitivity, calibration);

    setKnob({
      px: dx,
      py: dy,
      nx: evaluated.x,
      ny: evaluated.y,
      effectiveMag: evaluated.effectiveMag,
      sector: evaluated.sector,
      active: true,
    });

    onLiveSample?.({
      x: evaluated.x,
      y: evaluated.y,
      mag: evaluated.effectiveMag,
      sector: evaluated.sector,
    });

    // Emit when sector changes OR proportional magnitude moves into a new 10% bucket
    const magBucket = Math.round(evaluated.effectiveMag * 10);
    const shouldEmit =
      evaluated.sector !== lastEmitRef.current.cmd ||
      (calibration.proportionalSpeed &&
        evaluated.sector !== null &&
        Math.abs(magBucket - lastEmitRef.current.magBucket) >= 1);

    if (shouldEmit) {
      lastEmitRef.current = { cmd: evaluated.sector, magBucket };
      onVectorChange(evaluated.sector, evaluated.effectiveMag);
    }
  };

  const deadzoneRadiusPx = Math.max(8, (calibration.deadzonePct / 100) * MAX_TRAVEL);

  return (
    <div className="flex flex-col items-center">
      <div
        ref={padRef}
        role="application"
        aria-label="Calibrated virtual movement joystick"
        style={{ width: PAD_SIZE, height: PAD_SIZE }}
        onPointerDown={(e) => {
          if (disabled) return;
          e.preventDefault();
          draggingRef.current = true;
          activePointerIdRef.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // fallback handled by global window pointerup listener
          }
          resolveFromClient(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current || disabled) return;
          if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
            return;
          }
          resolveFromClient(e.clientX, e.clientY);
        }}
        onPointerUp={resetStick}
        onPointerCancel={resetStick}
        onLostPointerCapture={resetStick}
        className={cn(
          'relative flex touch-none select-none items-center justify-center rounded-full border transition-colors',
          disabled
            ? 'cursor-not-allowed border-[var(--glass-border)] opacity-45'
            : knob.active
              ? 'cursor-grabbing border-[var(--accent-amber)]/70 shadow-[0_0_28px_-8px_rgba(226,157,67,0.45)]'
              : 'cursor-grab border-[var(--glass-border-strong)]',
        )}
      >
        {/* Recessed gimbal housing background */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            background:
              'radial-gradient(circle at center, rgba(226,157,67,0.12) 0%, rgba(16,18,24,0.42) 66%, rgba(8,9,12,0.65) 100%)',
            boxShadow: 'inset 0 10px 28px rgba(0,0,0,0.52), 0 0 0 1px rgba(214,188,148,0.14)',
          }}
        />

        {/* SVG Precision Reticle: diagonal sector lines + live deadzone ring + vector beam */}
        <svg
          viewBox={`0 0 ${PAD_SIZE} ${PAD_SIZE}`}
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          {/* 45-degree quadrant boundaries (FWD / REV / L / R) */}
          <line
            x1={22}
            y1={22}
            x2={PAD_SIZE - 22}
            y2={PAD_SIZE - 22}
            stroke="rgba(214,188,148,0.14)"
            strokeDasharray="3 4"
          />
          <line
            x1={PAD_SIZE - 22}
            y1={22}
            x2={22}
            y2={PAD_SIZE - 22}
            stroke="rgba(214,188,148,0.14)"
            strokeDasharray="3 4"
          />
          {/* Crosshair */}
          <line
            x1={18}
            y1={PAD_SIZE / 2}
            x2={PAD_SIZE - 18}
            y2={PAD_SIZE / 2}
            stroke="rgba(214,188,148,0.18)"
          />
          <line
            x1={PAD_SIZE / 2}
            y1={18}
            x2={PAD_SIZE / 2}
            y2={PAD_SIZE - 18}
            stroke="rgba(214,188,148,0.18)"
          />

          {/* Calibrated Deadzone Circle (scales live with deadzonePct slider!) */}
          <circle
            cx={PAD_SIZE / 2}
            cy={PAD_SIZE / 2}
            r={deadzoneRadiusPx}
            fill={knob.active && knob.sector === null ? 'rgba(226,157,67,0.14)' : 'rgba(255,255,255,0.02)'}
            stroke={knob.sector !== null ? 'rgba(226,157,67,0.55)' : 'rgba(214,188,148,0.34)'}
            strokeDasharray="4 3"
            strokeWidth={1.2}
          />

          {/* Live analog vector beam from center to thumb puck */}
          {knob.active && (Math.abs(knob.px) > 2 || Math.abs(knob.py) > 2) && (
            <line
              x1={PAD_SIZE / 2}
              y1={PAD_SIZE / 2}
              x2={PAD_SIZE / 2 + knob.px}
              y2={PAD_SIZE / 2 + knob.py}
              stroke="#e29d43"
              strokeWidth={3}
              strokeLinecap="round"
              opacity={0.75}
            />
          )}
        </svg>

        {/* Active quadrant labels */}
        <span
          className={cn(
            'font-mono-tech pointer-events-none absolute top-2 text-[10px] font-semibold transition-colors',
            knob.sector === 'forward' ? 'text-[var(--accent-amber)]' : 'text-[var(--text-muted)]',
          )}
        >
          FWD
        </span>
        <span
          className={cn(
            'font-mono-tech pointer-events-none absolute bottom-2 text-[10px] font-semibold transition-colors',
            knob.sector === 'backward' ? 'text-[var(--accent-amber)]' : 'text-[var(--text-muted)]',
          )}
        >
          REV
        </span>
        <span
          className={cn(
            'font-mono-tech pointer-events-none absolute left-2.5 text-[10px] font-semibold transition-colors',
            knob.sector === 'turn_left' ? 'text-[var(--accent-amber)]' : 'text-[var(--text-muted)]',
          )}
        >
          L
        </span>
        <span
          className={cn(
            'font-mono-tech pointer-events-none absolute right-2.5 text-[10px] font-semibold transition-colors',
            knob.sector === 'turn_right' ? 'text-[var(--accent-amber)]' : 'text-[var(--text-muted)]',
          )}
        >
          R
        </span>

        {/* Machined Metallic Thumb Puck */}
        <div
          className="metallic-fill pointer-events-none flex items-center justify-center rounded-full border border-[#fff2d6]/65 transition-transform"
          style={{
            width: KNOB_RADIUS * 2,
            height: KNOB_RADIUS * 2,
            transform: `translate3d(${knob.px}px, ${knob.py}px, 0)`,
            transitionDuration: knob.active ? '0ms' : '210ms',
            transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
            boxShadow: knob.active
              ? '0 0 0 8px rgba(226,157,67,0.24), 0 12px 24px rgba(0,0,0,0.58), inset 0 2px 3px rgba(255,255,255,0.45)'
              : '0 8px 18px rgba(0,0,0,0.48), inset 0 2px 3px rgba(255,255,255,0.4)',
          }}
        >
          <span
            className={cn(
              'flex h-5 w-5 items-center justify-center rounded-full border transition-colors',
              knob.sector
                ? 'border-[#ffe4b3]/70 bg-[#1a1510]'
                : 'border-[#3a2d1d]/40 bg-[#15120e]/75',
            )}
          >
            <span
              className={cn(
                'h-2 w-2 rounded-full transition-colors',
                knob.sector ? 'bg-[#e29d43] shadow-[0_0_8px_#e29d43]' : 'bg-[#a98b60]/60',
              )}
            />
          </span>
        </div>
      </div>

      {/* Live calibrated readout badge */}
      <div className="font-mono-tech mt-3 flex flex-wrap items-center justify-center gap-2 text-[10px]">
        <span className="glass-subtle rounded-lg px-2 py-0.5 text-[var(--text-secondary)]">
          X {knob.nx >= 0 ? '+' : ''}
          {knob.nx.toFixed(2)} · Y {knob.ny >= 0 ? '+' : ''}
          {knob.ny.toFixed(2)}
        </span>
        <span
          className={cn(
            'rounded-lg border px-2 py-0.5 font-semibold',
            knob.sector
              ? 'border-[var(--accent-amber)]/40 bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
              : 'border-[var(--glass-border)] text-[var(--text-muted)]',
          )}
        >
          {disabled
            ? 'Locked (E-Stop)'
            : knob.sector
              ? `${movementLabel(knob.sector)} · ${Math.round(knob.effectiveMag * 100)}%`
              : `Center · DZ ${calibration.deadzonePct}%`}
        </span>
      </div>
    </div>
  );
};

import React from 'react';
import { AlertTriangle, CheckCircle2, Wrench } from 'lucide-react';
import type { JointConfig, JointRuntimeState, OperatingMode } from '@/types/robot';
import { cn, formatAngle, formatTimestamp } from '@/lib/utils';
import { SpotlightCard } from '@/components/effects/SpotlightCard';

interface ServoCardProps {
  joint: JointConfig;
  runtime: JointRuntimeState;
  operatingMode: OperatingMode;
  connected: boolean;
  disabled?: boolean;
  selected?: boolean;
  onSliderChange: (angle: number) => void;
  onHoverChange?: (hover: boolean) => void;
  onCalibrate: () => void;
  onSelect: () => void;
}

export const ServoCard: React.FC<ServoCardProps> = ({
  joint,
  runtime,
  operatingMode,
  connected,
  disabled = false,
  selected = false,
  onSliderChange,
  onHoverChange,
  onCalibrate,
  onSelect,
}) => {
  const span = Math.max(1, joint.maxAngle - joint.minAngle);
  const pct = Math.min(100, Math.max(0, ((runtime.commandedAngle - joint.minAngle) / span) * 100));

  return (
    <SpotlightCard
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
      onClick={onSelect}
      className={cn(
        'p-4 transition-all cursor-pointer',
        selected && 'border-[var(--accent-amber)]/60 ring-1 ring-[var(--accent-amber)]/35',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono-tech inline-flex h-5 w-5 items-center justify-center rounded-md bg-[var(--accent-amber-soft)] text-[10px] font-semibold text-[var(--accent-amber)]">
              {joint.servoIndex + 1}
            </span>
            <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              {joint.label}
            </h3>
          </div>
          <p className="font-mono-tech mt-1 text-[10px] text-[var(--text-muted)]">
            CH {joint.pcaChannel} · GPIO {joint.gpioPin} · Dir {joint.direction === 1 ? '+1' : '-1'}
          </p>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCalibrate();
          }}
          title={`Calibrate ${joint.label}`}
          className="glass-subtle rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:text-[var(--accent-amber)] cursor-pointer"
        >
          <Wrench className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Angle readout: distinctly separates Commanded vs Confirmed physical angle */}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="glass-subtle rounded-xl px-2.5 py-2">
          <p className="font-mono-tech text-[9px] uppercase tracking-[0.15em] text-[var(--text-muted)]">
            Target
          </p>
          <p className="font-mono-tech mt-0.5 text-lg font-semibold text-[var(--text-primary)]">
            {formatAngle(runtime.commandedAngle)}
          </p>
        </div>
        <div className="glass-subtle rounded-xl px-2.5 py-2">
          <p className="font-mono-tech text-[9px] uppercase tracking-[0.15em] text-[var(--text-muted)]">
            {operatingMode === 'hardware' && connected ? 'HW ACK' : 'Simulated'}
          </p>
          <p className="font-mono-tech mt-0.5 text-lg font-semibold text-[var(--accent-champagne)]">
            {operatingMode === 'hardware' && connected
              ? formatAngle(runtime.confirmedAngle)
              : formatAngle(runtime.commandedAngle)}
          </p>
        </div>
      </div>

      {/* Safe-clamped slider */}
      <div className="mt-4" onClick={(e) => e.stopPropagation()}>
        <input
          type="range"
          min={joint.minAngle}
          max={joint.maxAngle}
          step={0.5}
          disabled={disabled}
          value={runtime.commandedAngle}
          onChange={(e) => onSliderChange(Number(e.target.value))}
          style={{ '--slider-pct': `${pct}%` } as React.CSSProperties}
          className="robotics-slider disabled:opacity-40"
          aria-label={`${joint.label} angle`}
        />
        <div className="font-mono-tech mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
          <span>Min {joint.minAngle}°</span>
          <span>Neutral {joint.neutralAngle}°</span>
          <span>Max {joint.maxAngle}°</span>
        </div>
      </div>

      {/* Quick nudge buttons */}
      <div className="mt-3 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
        {[-10, -2, 0, 2, 10].map((delta) => (
          <button
            key={delta}
            type="button"
            disabled={disabled}
            onClick={() =>
              onSliderChange(
                delta === 0
                  ? joint.neutralAngle + joint.calibrationOffset
                  : runtime.commandedAngle + delta,
              )
            }
            className="glass-subtle font-mono-tech flex-1 rounded-lg py-1 text-[10px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--glass-border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
          >
            {delta === 0 ? 'Zero' : delta > 0 ? `+${delta}°` : `${delta}°`}
          </button>
        ))}
      </div>

      {/* Status footer */}
      <div className="mt-3 flex items-center justify-between text-[10px]">
        {runtime.lastError ? (
          <span className="flex items-center gap-1 text-[var(--status-danger)] truncate">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span className="truncate">{runtime.lastError}</span>
          </span>
        ) : runtime.lastAckAt && operatingMode === 'hardware' ? (
          <span className="flex items-center gap-1 text-[var(--status-ok)]">
            <CheckCircle2 className="h-3 w-3 shrink-0" />
            ACK {formatTimestamp(runtime.lastAckAt)}
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                runtime.moving ? 'bg-[var(--accent-amber)]' : 'bg-[var(--text-muted)]/50',
              )}
            />
            {runtime.moving ? 'Moving' : 'Idle'}
          </span>
        )}
        <span className="font-mono-tech text-[var(--text-muted)]">
          off {joint.calibrationOffset >= 0 ? `+${joint.calibrationOffset}` : joint.calibrationOffset}°
        </span>
      </div>
    </SpotlightCard>
  );
};

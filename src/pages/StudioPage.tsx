import React, { Suspense, lazy, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { MovementCommand } from '@/types/robot';
import { useRobotStore } from '@/store/useRobotStore';
import { sendMovementCommand } from '@/hooks/useESP32Socket';
import { GlassCard, ModeBadge, SectionHeader } from '@/components/ui/GlassCard';
import { RobotStudioControls } from '@/components/robot3d/RobotStudioControls';
import { cn, formatAngle } from '@/lib/utils';

const RobotCanvas = lazy(() =>
  import('@/components/robot3d/RobotCanvas').then((m) => ({ default: m.RobotCanvas })),
);

const MOTIONS: Array<{ id: MovementCommand; label: string }> = [
  { id: 'stand', label: 'Stand' },
  { id: 'forward', label: 'Forward' },
  { id: 'backward', label: 'Backward' },
  { id: 'turn_left', label: 'Turn Left' },
  { id: 'turn_right', label: 'Turn Right' },
  { id: 'sit', label: 'Sit' },
  { id: 'crouch', label: 'Crouch' },
  { id: 'wave', label: 'Wave' },
  { id: 'dance', label: 'Dance' },
  { id: 'stop', label: 'Stop' },
];

export const StudioPage: React.FC = () => {
  const stageRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const config = useRobotStore((s) => s.config);
  const currentMovement = useRobotStore((s) => s.currentMovement);
  const selectedJoint = useRobotStore((s) => s.selectedJoint);
  const setSelectedJoint = useRobotStore((s) => s.setSelectedJoint);
  const setHighlightedJoint = useRobotStore((s) => s.setHighlightedJoint);
  const displayAngles = useRobotStore((s) => s.displayAngles);
  const showCadReference = useRobotStore((s) => s.showCadReference);
  const setShowCadReference = useRobotStore((s) => s.setShowCadReference);
  const estopActive = useRobotStore((s) => s.estopActive);
  const customCad = useRobotStore((s) => s.customCad);
  const setCustomCad = useRobotStore((s) => s.setCustomCad);

  const toggleFullscreen = async () => {
    const el = stageRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const selectedCfg = config.joints.find((j) => j.id === selectedJoint);

  return (
    <div className="space-y-5 pb-8">
      <SectionHeader
        eyebrow="Interactive Kinematics Viewport"
        title="3D Robot Studio"
        description="Faithful 8-servo approximation of your Fusion 360 'dog main body*' CAD assembly. Click any hip drum or knee pivot to inspect joint angles, or import an exported .glb / .obj / .stl file."
        action={
          <ModeBadge
            tone="sim"
            label={customCad.url ? `Custom CAD: ${customCad.format?.toUpperCase()}` : 'Approx. CAD Geometry'}
          />
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Main 3D viewport */}
        <div
          ref={stageRef}
          className={cn(
            'glass-panel glass-edge-highlight relative overflow-hidden rounded-3xl xl:col-span-9',
            isFullscreen ? 'h-screen rounded-none' : 'min-h-[520px] h-[64vh]',
          )}
        >
          {/* Floating top controls */}
          <div className="pointer-events-none absolute inset-x-4 top-4 z-20">
            <RobotStudioControls
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
            />
          </div>

          {/* Reference CAD photo picture-in-picture */}
          {showCadReference && (
            <div className="glass-panel-strong absolute right-4 bottom-20 z-20 w-64 overflow-hidden rounded-2xl p-2">
              <div className="mb-1.5 flex items-center justify-between px-1">
                <span className="font-mono-tech text-[9px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
                  Source CAD · dog main body*
                </span>
                <button
                  type="button"
                  onClick={() => setShowCadReference(false)}
                  className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <img
                src="/reference/cad-reference.jpg"
                alt="Uploaded CAD reference photo"
                className="h-36 w-full rounded-xl object-cover"
              />
              <p className="mt-1.5 px-1 text-[10px] leading-snug text-[var(--text-muted)]">
                Visual approximation only — link lengths and servo signs remain configurable.
              </p>
            </div>
          )}

          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
                Initializing WebGL scene…
              </div>
            }
          >
            <RobotCanvas entranceAnimate={false} />
          </Suspense>

          {/* Bottom live motion selector */}
          <div className="pointer-events-auto absolute inset-x-4 bottom-4 z-20 flex flex-wrap items-center justify-between gap-2">
            <div className="glass-panel-strong flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl p-1.5">
              {MOTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={estopActive && m.id !== 'stop'}
                  onClick={() => sendMovementCommand(m.id)}
                  className={cn(
                    'whitespace-nowrap rounded-xl px-2.5 py-1.5 text-xs font-medium transition cursor-pointer disabled:opacity-40',
                    currentMovement === m.id
                      ? 'bg-[var(--accent-amber)] text-[#111] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-white/10 hover:text-[var(--text-primary)]',
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Joint Inspector Panel */}
        <div className="space-y-4 xl:col-span-3">
          <GlassCard padding="sm">
            <p className="font-mono-tech mb-2 text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              8-Joint Hierarchy
            </p>
            <div className="space-y-1.5">
              {config.joints.map((j) => {
                const active = selectedJoint === j.id;
                return (
                  <button
                    key={j.id}
                    type="button"
                    onMouseEnter={() => setHighlightedJoint(j.id)}
                    onMouseLeave={() => setHighlightedJoint(null)}
                    onClick={() => setSelectedJoint(active ? null : j.id)}
                    className={cn(
                      'flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer',
                      active
                        ? 'border-[var(--accent-amber)]/60 bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                        : 'border-transparent hover:bg-white/5 text-[var(--text-secondary)]',
                    )}
                  >
                    <span>
                      <span className="font-mono-tech mr-2 text-[10px] text-[var(--accent-amber)]">
                        S{j.servoIndex + 1}
                      </span>
                      {j.label}
                    </span>
                    <span className="font-mono-tech font-semibold text-[var(--text-primary)]">
                      {formatAngle(displayAngles[j.id])}
                    </span>
                  </button>
                );
              })}
            </div>
          </GlassCard>

          {selectedCfg && (
            <GlassCard padding="sm">
              <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
                Selected Joint
              </p>
              <h3 className="font-display mt-1 text-base font-semibold">{selectedCfg.label}</h3>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">{selectedCfg.description}</p>
              <div className="font-mono-tech mt-3 grid grid-cols-2 gap-2 text-[11px]">
                <div className="glass-subtle rounded-lg p-2">
                  <span className="block text-[9px] text-[var(--text-muted)]">LIMITS</span>
                  {selectedCfg.minAngle}° – {selectedCfg.maxAngle}°
                </div>
                <div className="glass-subtle rounded-lg p-2">
                  <span className="block text-[9px] text-[var(--text-muted)]">NEUTRAL</span>
                  {selectedCfg.neutralAngle}° ({selectedCfg.calibrationOffset >= 0 ? `+${selectedCfg.calibrationOffset}` : selectedCfg.calibrationOffset})
                </div>
                <div className="glass-subtle rounded-lg p-2">
                  <span className="block text-[9px] text-[var(--text-muted)]">PCA9685</span>
                  CH {selectedCfg.pcaChannel}
                </div>
                <div className="glass-subtle rounded-lg p-2">
                  <span className="block text-[9px] text-[var(--text-muted)]">ESP32 GPIO</span>
                  Pin {selectedCfg.gpioPin}
                </div>
              </div>
            </GlassCard>
          )}

          {customCad.url && (
            <GlassCard padding="sm">
              <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
                Custom CAD Scale
              </p>
              <input
                type="range"
                min={0.3}
                max={2.5}
                step={0.05}
                value={customCad.scale}
                onChange={(e) => setCustomCad({ scale: Number(e.target.value) })}
                style={{ '--slider-pct': `${((customCad.scale - 0.3) / 2.2) * 100}%` } as React.CSSProperties}
                className="robotics-slider mt-3"
              />
              <p className="font-mono-tech mt-1 text-[10px] text-[var(--text-muted)]">
                Scale factor: {customCad.scale.toFixed(2)}×
              </p>
            </GlassCard>
          )}
        </div>
      </div>
    </div>
  );
};

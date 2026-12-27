import React, { Suspense, lazy, useEffect, useCallback, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Crosshair,
  Hand,
  Music,
  RotateCcw,
  Sliders,
  Square,
} from 'lucide-react';
import type { GaitMode, MovementCommand } from '@/types/robot';
import { useRobotStore } from '@/store/useRobotStore';
import { sendMovementCommand } from '@/hooks/useESP32Socket';
import {
  DEFAULT_JOYSTICK_CALIBRATION,
  loadJoystickCalibration,
  saveJoystickCalibration,
  type JoystickCalibration,
} from '@/lib/joystickConfig';
import { GlassCard, ModeBadge, SectionHeader } from '@/components/ui/GlassCard';
import { VirtualJoystick } from '@/components/controls/VirtualJoystick';
import { EmergencyStopButton } from '@/components/controls/EmergencyStopButton';
import { cn, movementLabel } from '@/lib/utils';

const RobotCanvas = lazy(() =>
  import('@/components/robot3d/RobotCanvas').then((m) => ({ default: m.RobotCanvas })),
);

const KEY_TO_MOVE: Record<string, MovementCommand> = {
  w: 'forward',
  arrowup: 'forward',
  s: 'backward',
  arrowdown: 'backward',
  a: 'turn_left',
  arrowleft: 'turn_left',
  d: 'turn_right',
  arrowright: 'turn_right',
};

export const MovementPage: React.FC = () => {
  const currentMovement = useRobotStore((s) => s.currentMovement);
  const gait = useRobotStore((s) => s.gait);
  const setGait = useRobotStore((s) => s.setGait);
  const speed = useRobotStore((s) => s.speed);
  const setSpeed = useRobotStore((s) => s.setSpeed);
  const sensitivity = useRobotStore((s) => s.sensitivity);
  const setSensitivity = useRobotStore((s) => s.setSensitivity);
  const holdToMove = useRobotStore((s) => s.holdToMove);
  const setHoldToMove = useRobotStore((s) => s.setHoldToMove);
  const keyboardEnabled = useRobotStore((s) => s.keyboardEnabled);
  const setKeyboardEnabled = useRobotStore((s) => s.setKeyboardEnabled);
  const estopActive = useRobotStore((s) => s.estopActive);
  const operatingMode = useRobotStore((s) => s.operatingMode);
  const pushToast = useRobotStore((s) => s.pushToast);

  const [joystickCalib, setJoystickCalib] = useState<JoystickCalibration>(() =>
    loadJoystickCalibration(),
  );
  const [showCalibPanel, setShowCalibPanel] = useState(false);
  const [activeSpeedDisplay, setActiveSpeedDisplay] = useState<number | null>(null);
  const liveStickRef = useRef({ x: 0, y: 0 });

  const updateCalib = (patch: Partial<JoystickCalibration>) => {
    setJoystickCalib((prev) => {
      const next = { ...prev, ...patch };
      saveJoystickCalibration(next);
      return next;
    });
  };

  const issueMove = useCallback(
    (cmd: MovementCommand, customSpeed?: number) => {
      if (customSpeed === undefined) setActiveSpeedDisplay(null);
      sendMovementCommand(cmd, customSpeed ?? speed, gait);
    },
    [speed, gait],
  );

  const handleJoystickVector = useCallback(
    (cmd: MovementCommand | null, effectiveMag: number) => {
      if (!cmd) {
        setActiveSpeedDisplay(null);
        sendMovementCommand('stop', 0, gait);
        return;
      }
      const targetSpeed = joystickCalib.proportionalSpeed
        ? Math.max(15, Math.round(speed * Math.max(0.2, effectiveMag)))
        : speed;
      setActiveSpeedDisplay(targetSpeed);
      sendMovementCommand(cmd, targetSpeed, gait);
    },
    [gait, joystickCalib.proportionalSpeed, speed],
  );

  // WASD + Arrow keys listener (safely ignores inputs/textareas)
  useEffect(() => {
    if (!keyboardEnabled) return;
    const activeKeys = new Set<string>();

    const isEditable = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === ' ') {
        e.preventDefault();
        sendMovementCommand('stop', 0, gait);
        return;
      }
      const mapped = KEY_TO_MOVE[k];
      if (!mapped) return;
      if (k.startsWith('arrow')) e.preventDefault();
      if (activeKeys.has(k)) return;
      activeKeys.add(k);
      issueMove(mapped);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (!activeKeys.has(k)) return;
      activeKeys.delete(k);
      if (holdToMove && activeKeys.size === 0) {
        sendMovementCommand('stop', 0, gait);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [keyboardEnabled, holdToMove, gait, issueMove]);

  const dpadProps = (cmd: MovementCommand) =>
    holdToMove
      ? {
          onPointerDown: () => issueMove(cmd),
          onPointerUp: () => issueMove('stop'),
          onPointerLeave: () => {
            if (currentMovement === cmd) issueMove('stop');
          },
          onPointerCancel: () => issueMove('stop'),
        }
      : {
          onClick: () => issueMove(cmd),
        };

  return (
    <div className="space-y-6 pb-8">
      <SectionHeader
        eyebrow="Locomotion & Safety"
        title="Movement Control Center"
        description="Coordinate all 8 servos with real-time 2-DOF inverse kinematics. Differential skid-steering turns the quadruped without lateral hip servos."
        action={
          <ModeBadge
            tone={estopActive ? 'danger' : operatingMode === 'hardware' ? 'ok' : 'sim'}
            label={
              estopActive
                ? 'Locked by E-Stop'
                : `${movementLabel(currentMovement)} · ${activeSpeedDisplay ?? speed}%`
            }
          />
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Live 3D reaction stage */}
        <GlassCard padding="none" className="relative overflow-hidden xl:col-span-7 min-h-[380px]">
          <div className="pointer-events-none absolute top-4 left-4 z-10 flex items-center gap-2">
            <ModeBadge tone="neutral" label={`Gait: ${gait}`} />
            <ModeBadge tone="neutral" label={holdToMove ? 'Hold-to-Move' : 'Latch Mode'} />
          </div>
          <div className="h-[420px] w-full">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
                  Loading 3D motion preview…
                </div>
              }
            >
              <RobotCanvas compact entranceAnimate={false} />
            </Suspense>
          </div>

          {/* Preset Poses Bar */}
          <div className="border-t border-[var(--glass-border)] p-4">
            <p className="font-mono-tech mb-2.5 text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Postures & Actions
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {(
                [
                  { id: 'stand', label: 'Stand' },
                  { id: 'sit', label: 'Sit' },
                  { id: 'crouch', label: 'Crouch' },
                  { id: 'wave', label: 'Wave', icon: Hand },
                  { id: 'dance', label: 'Dance', icon: Music },
                ] as const
              ).map((item) => {
                const Icon = 'icon' in item ? item.icon : null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={estopActive}
                    onClick={() => issueMove(item.id)}
                    className={cn(
                      'glass-subtle flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition disabled:opacity-40 cursor-pointer',
                      currentMovement === item.id
                        ? 'bg-[var(--accent-amber)] text-[#111] border-[var(--accent-amber)]'
                        : 'text-[var(--text-primary)] hover:border-[var(--glass-border-strong)]',
                    )}
                  >
                    {Icon && <Icon className="h-3.5 w-3.5" />}
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </GlassCard>

        {/* Right Controls Column */}
        <div className="space-y-5 xl:col-span-5">
          {/* Calibrated Joystick + D-pad */}
          <GlassCard className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                  Analog Gimbal &amp; Pad
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCalibPanel((v) => !v)}
                className={cn(
                  'glass-subtle inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-medium transition cursor-pointer',
                  showCalibPanel
                    ? 'border-[var(--accent-amber)]/60 text-[var(--accent-amber)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                <Sliders className="h-3 w-3" />
                Calibrate Stick
              </button>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:items-center">
              <VirtualJoystick
                disabled={estopActive}
                sensitivity={sensitivity}
                calibration={joystickCalib}
                onVectorChange={handleJoystickVector}
                onLiveSample={(s) => {
                  liveStickRef.current = { x: s.x, y: s.y };
                }}
              />

              {/* Directional buttons */}
              <div className="flex flex-col items-center">
                <div className="grid grid-cols-3 gap-2">
                  <div />
                  <button
                    type="button"
                    disabled={estopActive}
                    aria-label="Move forward"
                    className={cn(
                      'glass-subtle flex h-14 w-14 select-none touch-none items-center justify-center rounded-2xl transition disabled:opacity-40 cursor-pointer',
                      currentMovement === 'forward' && 'bg-[var(--accent-amber)] text-[#111]',
                    )}
                    {...dpadProps('forward')}
                  >
                    <ArrowUp className="h-5 w-5" />
                  </button>
                  <div />

                  <button
                    type="button"
                    disabled={estopActive}
                    aria-label="Turn left"
                    className={cn(
                      'glass-subtle flex h-14 w-14 select-none touch-none items-center justify-center rounded-2xl transition disabled:opacity-40 cursor-pointer',
                      currentMovement === 'turn_left' && 'bg-[var(--accent-amber)] text-[#111]',
                    )}
                    {...dpadProps('turn_left')}
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Stop"
                    onClick={() => issueMove('stop')}
                    className="glass-subtle flex h-14 w-14 items-center justify-center rounded-2xl border-[var(--status-warn)]/40 text-[var(--status-warn)] hover:bg-[var(--status-warn-bg)] cursor-pointer"
                  >
                    <Square className="h-4 w-4 fill-current" />
                  </button>
                  <button
                    type="button"
                    disabled={estopActive}
                    aria-label="Turn right"
                    className={cn(
                      'glass-subtle flex h-14 w-14 select-none touch-none items-center justify-center rounded-2xl transition disabled:opacity-40 cursor-pointer',
                      currentMovement === 'turn_right' && 'bg-[var(--accent-amber)] text-[#111]',
                    )}
                    {...dpadProps('turn_right')}
                  >
                    <ArrowRight className="h-5 w-5" />
                  </button>

                  <div />
                  <button
                    type="button"
                    disabled={estopActive}
                    aria-label="Move backward"
                    className={cn(
                      'glass-subtle flex h-14 w-14 select-none touch-none items-center justify-center rounded-2xl transition disabled:opacity-40 cursor-pointer',
                      currentMovement === 'backward' && 'bg-[var(--accent-amber)] text-[#111]',
                    )}
                    {...dpadProps('backward')}
                  >
                    <ArrowDown className="h-5 w-5" />
                  </button>
                  <div />
                </div>
                <p className="font-mono-tech mt-3 text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  WASD / Arrows · Space = Stop
                </p>
              </div>
            </div>

            {/* Inline Joystick Calibration Drawer */}
            {showCalibPanel && (
              <div className="space-y-3 rounded-2xl border border-[var(--glass-border-strong)] bg-black/15 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tech text-[10px] uppercase tracking-[0.15em] text-[var(--accent-amber)]">
                    Joystick Calibration
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        updateCalib({ centerBiasX: 0, centerBiasY: 0 });
                        pushToast('Joystick centered', 'Center bias reset to (0.00, 0.00).', 'info');
                      }}
                      className="glass-subtle inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] cursor-pointer"
                    >
                      <Crosshair className="h-3 w-3" />
                      Zero Center
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setJoystickCalib({ ...DEFAULT_JOYSTICK_CALIBRATION });
                        saveJoystickCalibration(DEFAULT_JOYSTICK_CALIBRATION);
                        pushToast('Calibration reset', 'Restored default joystick tuning.', 'info');
                      }}
                      className="glass-subtle inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Deadzone Radius</span>
                    <span className="font-mono-tech font-semibold text-[var(--accent-amber)]">
                      {joystickCalib.deadzonePct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={45}
                    value={joystickCalib.deadzonePct}
                    onChange={(e) => updateCalib({ deadzonePct: Number(e.target.value) })}
                    style={
                      {
                        '--slider-pct': `${((joystickCalib.deadzonePct - 10) / 35) * 100}%`,
                      } as React.CSSProperties
                    }
                    className="robotics-slider"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[10px]">
                      <span className="text-[var(--text-muted)]">Center Bias X</span>
                      <span className="font-mono-tech">{joystickCalib.centerBiasX.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={-0.15}
                      max={0.15}
                      step={0.01}
                      value={joystickCalib.centerBiasX}
                      onChange={(e) => updateCalib({ centerBiasX: Number(e.target.value) })}
                      style={
                        {
                          '--slider-pct': `${((joystickCalib.centerBiasX + 0.15) / 0.3) * 100}%`,
                        } as React.CSSProperties
                      }
                      className="robotics-slider"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[10px]">
                      <span className="text-[var(--text-muted)]">Center Bias Y</span>
                      <span className="font-mono-tech">{joystickCalib.centerBiasY.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={-0.15}
                      max={0.15}
                      step={0.01}
                      value={joystickCalib.centerBiasY}
                      onChange={(e) => updateCalib({ centerBiasY: Number(e.target.value) })}
                      style={
                        {
                          '--slider-pct': `${((joystickCalib.centerBiasY + 0.15) / 0.3) * 100}%`,
                        } as React.CSSProperties
                      }
                      className="robotics-slider"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {(['expo', 'linear'] as const).map((curve) => (
                    <button
                      key={curve}
                      type="button"
                      onClick={() => updateCalib({ curve })}
                      className={cn(
                        'glass-subtle rounded-xl py-1.5 text-[11px] font-medium capitalize cursor-pointer',
                        joystickCalib.curve === curve
                          ? 'border-[var(--accent-amber)]/60 text-[var(--accent-amber)]'
                          : 'text-[var(--text-secondary)]',
                      )}
                    >
                      {curve === 'expo' ? 'Precision Expo' : 'Linear Curve'}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateCalib({ proportionalSpeed: !joystickCalib.proportionalSpeed })
                    }
                    className={cn(
                      'glass-subtle rounded-xl px-2 py-1.5 text-[10px] font-medium cursor-pointer',
                      joystickCalib.proportionalSpeed
                        ? 'border-[var(--accent-amber)]/50 text-[var(--accent-amber)]'
                        : 'text-[var(--text-secondary)]',
                    )}
                  >
                    Analog Throttle: {joystickCalib.proportionalSpeed ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateCalib({ invertY: !joystickCalib.invertY })}
                    className={cn(
                      'glass-subtle rounded-xl px-2 py-1.5 text-[10px] font-medium cursor-pointer',
                      joystickCalib.invertY
                        ? 'border-[var(--accent-amber)]/50 text-[var(--accent-amber)]'
                        : 'text-[var(--text-secondary)]',
                    )}
                  >
                    Invert Y: {joystickCalib.invertY ? 'YES' : 'NO'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateCalib({ invertX: !joystickCalib.invertX })}
                    className={cn(
                      'glass-subtle rounded-xl px-2 py-1.5 text-[10px] font-medium cursor-pointer',
                      joystickCalib.invertX
                        ? 'border-[var(--accent-amber)]/50 text-[var(--accent-amber)]'
                        : 'text-[var(--text-secondary)]',
                    )}
                  >
                    Invert X: {joystickCalib.invertX ? 'YES' : 'NO'}
                  </button>
                </div>
              </div>
            )}
          </GlassCard>

          {/* Speed, Sensitivity & Gait settings */}
          <GlassCard className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--text-secondary)]">Max Speed</span>
                <span className="font-mono-tech font-semibold text-[var(--accent-amber)]">{speed}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                style={{ '--slider-pct': `${((speed - 10) / 90) * 100}%` } as React.CSSProperties}
                className="robotics-slider"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--text-secondary)]">Joystick Sensitivity</span>
                <span className="font-mono-tech font-semibold">{sensitivity}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                value={sensitivity}
                onChange={(e) => setSensitivity(Number(e.target.value))}
                style={{ '--slider-pct': `${((sensitivity - 20) / 80) * 100}%` } as React.CSSProperties}
                className="robotics-slider"
              />
            </div>

            <div>
              <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Walking Gait Mode</p>
              <div className="grid grid-cols-3 gap-2">
                {(['trot', 'walk', 'crawl'] as GaitMode[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGait(g)}
                    className={cn(
                      'glass-subtle rounded-xl py-2 text-xs font-semibold capitalize transition cursor-pointer',
                      gait === g
                        ? 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)] border-[var(--glass-border-strong)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setHoldToMove(!holdToMove)}
                className={cn(
                  'glass-subtle rounded-xl px-3 py-2 text-xs font-medium transition cursor-pointer',
                  holdToMove ? 'border-[var(--accent-amber)]/50 text-[var(--accent-amber)]' : 'text-[var(--text-secondary)]',
                )}
              >
                Hold-to-Move: {holdToMove ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => setKeyboardEnabled(!keyboardEnabled)}
                className={cn(
                  'glass-subtle rounded-xl px-3 py-2 text-xs font-medium transition cursor-pointer',
                  keyboardEnabled ? 'border-[var(--accent-amber)]/50 text-[var(--accent-amber)]' : 'text-[var(--text-secondary)]',
                )}
              >
                Keyboard: {keyboardEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </GlassCard>

          {/* Prominent Emergency Stop */}
          <EmergencyStopButton />
        </div>
      </div>
    </div>
  );
};

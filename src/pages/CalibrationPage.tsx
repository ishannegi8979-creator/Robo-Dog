import React, { useRef, useState } from 'react';
import { Download, RotateCcw, Send, Upload } from 'lucide-react';
import type { JointId } from '@/types/robot';
import { useRobotStore } from '@/store/useRobotStore';
import { sendCalibrationUpdate, sendNeutralPose, sendServoCommand } from '@/hooks/useESP32Socket';
import { exportConfigAsJson } from '@/lib/robotConfig';
import { downloadTextFile } from '@/lib/utils';
import { GlassCard, ModeBadge, SectionHeader } from '@/components/ui/GlassCard';
import { MetallicButton } from '@/components/effects/MotionPrimitives';
import { cn } from '@/lib/utils';

export const CalibrationPage: React.FC = () => {
  const config = useRobotStore((s) => s.config);
  const selectedJoint = useRobotStore((s) => s.selectedJoint);
  const setSelectedJoint = useRobotStore((s) => s.setSelectedJoint);
  const updateJointConfig = useRobotStore((s) => s.updateJointConfig);
  const updateDimensions = useRobotStore((s) => s.updateDimensions);
  const importConfig = useRobotStore((s) => s.importConfig);
  const resetConfigToDefaults = useRobotStore((s) => s.resetConfigToDefaults);
  const connectionState = useRobotStore((s) => s.connectionState);
  const teamVerified = useRobotStore((s) => s.teamVerified);
  const pushToast = useRobotStore((s) => s.pushToast);

  const [activeId, setActiveId] = useState<JointId>(selectedJoint ?? config.joints[0].id);
  const fileRef = useRef<HTMLInputElement>(null);

  const joint = config.joints.find((j) => j.id === activeId) ?? config.joints[0];
  const dims = config.dimensions;

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.joints) || parsed.joints.length !== 8) {
        throw new Error('Config must define exactly 8 joints.');
      }
      importConfig(parsed);
      pushToast('Configuration imported', `${file.name} loaded and applied to 3D rig.`, 'success');
    } catch (err) {
      pushToast('Import failed', (err as Error).message, 'error');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <SectionHeader
        eyebrow="Kinematics & Trim"
        title="Calibration & Geometry"
        description="Tune neutral angles, mechanical offsets, safe min/max stops, servo directions, GPIO/PCA channels, and configurable link dimensions without hardcoding assumptions."
        action={
          <>
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImport} />
            <MetallicButton variant="glass" onClick={() => fileRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" />
              Import JSON
            </MetallicButton>
            <MetallicButton
              variant="glass"
              onClick={() => downloadTextFile('robot-config.json', exportConfigAsJson(config))}
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </MetallicButton>
            <MetallicButton
              variant="glass"
              onClick={() => {
                resetConfigToDefaults();
                pushToast('Defaults restored', 'All 8 joints and dimensions reset to baseline.', 'info');
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </MetallicButton>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Joint Selector */}
        <GlassCard padding="sm" className="xl:col-span-4">
          <p className="font-mono-tech mb-2.5 px-1 text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
            Select Joint to Calibrate
          </p>
          <div className="space-y-1.5">
            {config.joints.map((j) => (
              <button
                key={j.id}
                type="button"
                onClick={() => {
                  setActiveId(j.id);
                  setSelectedJoint(j.id);
                }}
                className={cn(
                  'flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition cursor-pointer',
                  activeId === j.id
                    ? 'border-[var(--accent-amber)]/60 bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:bg-white/5',
                )}
              >
                <div>
                  <span className="font-semibold block">{j.label}</span>
                  <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                    [{j.minAngle}°–{j.maxAngle}°] · Neutral {j.neutralAngle}° · Off{' '}
                    {j.calibrationOffset >= 0 ? `+${j.calibrationOffset}` : j.calibrationOffset}°
                  </span>
                </div>
                <span className="font-mono-tech text-[10px] text-[var(--accent-amber)]">
                  Dir {j.direction === 1 ? '+1' : '-1'}
                </span>
              </button>
            ))}
          </div>
        </GlassCard>

        {/* Active Joint Calibration Form */}
        <GlassCard className="space-y-5 xl:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
                Servo {joint.servoIndex + 1} · {joint.id}
              </p>
              <h2 className="font-display mt-0.5 text-xl font-semibold">{joint.label}</h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">{joint.description}</p>
            </div>
            <ModeBadge
              tone={connectionState === 'connected' ? 'ok' : 'sim'}
              label={connectionState === 'connected' ? 'ESP32 Sync Ready' : 'Local Config Only'}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="glass-subtle rounded-xl p-3">
              <span className="font-mono-tech block text-[10px] uppercase text-[var(--text-muted)]">
                Neutral Angle (°)
              </span>
              <input
                type="number"
                value={joint.neutralAngle}
                min={joint.minAngle}
                max={joint.maxAngle}
                step={0.5}
                onChange={(e) => updateJointConfig(joint.id, { neutralAngle: Number(e.target.value) })}
                className="robotics-input font-mono-tech mt-1.5 w-full rounded-lg px-3 py-1.5 text-sm outline-none"
              />
            </label>

            <label className="glass-subtle rounded-xl p-3">
              <span className="font-mono-tech block text-[10px] uppercase text-[var(--text-muted)]">
                Trim Offset (°)
              </span>
              <input
                type="number"
                value={joint.calibrationOffset}
                min={-35}
                max={35}
                step={0.5}
                onChange={(e) =>
                  updateJointConfig(joint.id, { calibrationOffset: Number(e.target.value) })
                }
                className="robotics-input font-mono-tech mt-1.5 w-full rounded-lg px-3 py-1.5 text-sm outline-none"
              />
            </label>

            <div className="glass-subtle rounded-xl p-3">
              <span className="font-mono-tech block text-[10px] uppercase text-[var(--text-muted)]">
                Rotation Direction
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                {([1, -1] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => updateJointConfig(joint.id, { direction: dir })}
                    className={cn(
                      'font-mono-tech rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer',
                      joint.direction === dir
                        ? 'bg-[var(--accent-amber)] text-[#111]'
                        : 'bg-white/5 text-[var(--text-secondary)]',
                    )}
                  >
                    {dir === 1 ? '+1 Normal' : '-1 Invert'}
                  </button>
                ))}
              </div>
            </div>

            <label className="glass-subtle rounded-xl p-3">
              <span className="font-mono-tech block text-[10px] uppercase text-[var(--text-muted)]">
                Safe Min Limit (°)
              </span>
              <input
                type="number"
                value={joint.minAngle}
                min={0}
                max={175}
                onChange={(e) => updateJointConfig(joint.id, { minAngle: Number(e.target.value) })}
                className="robotics-input font-mono-tech mt-1.5 w-full rounded-lg px-3 py-1.5 text-sm outline-none"
              />
            </label>

            <label className="glass-subtle rounded-xl p-3">
              <span className="font-mono-tech block text-[10px] uppercase text-[var(--text-muted)]">
                Safe Max Limit (°)
              </span>
              <input
                type="number"
                value={joint.maxAngle}
                min={5}
                max={180}
                onChange={(e) => updateJointConfig(joint.id, { maxAngle: Number(e.target.value) })}
                className="robotics-input font-mono-tech mt-1.5 w-full rounded-lg px-3 py-1.5 text-sm outline-none"
              />
            </label>

            <div className="glass-subtle grid grid-cols-2 gap-2 rounded-xl p-3">
              <label>
                <span className="font-mono-tech block text-[9px] uppercase text-[var(--text-muted)]">
                  PCA CH
                </span>
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={joint.pcaChannel}
                  onChange={(e) =>
                    updateJointConfig(joint.id, { pcaChannel: Number(e.target.value) })
                  }
                  className="robotics-input font-mono-tech mt-1 w-full rounded px-2 py-1 text-xs outline-none"
                />
              </label>
              <label>
                <span className="font-mono-tech block text-[9px] uppercase text-[var(--text-muted)]">
                  GPIO
                </span>
                <input
                  type="number"
                  min={0}
                  max={39}
                  value={joint.gpioPin}
                  onChange={(e) => updateJointConfig(joint.id, { gpioPin: Number(e.target.value) })}
                  className="robotics-input font-mono-tech mt-1 w-full rounded px-2 py-1 text-xs outline-none"
                />
              </label>
            </div>
          </div>

          {/* Live Nudge + Push */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--glass-border)] pt-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {[-5, -1, 0, 1, 5].map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => {
                    const target =
                      step === 0
                        ? joint.neutralAngle + joint.calibrationOffset
                        : joint.neutralAngle + joint.calibrationOffset + step;
                    if (step !== 0) {
                      updateJointConfig(joint.id, {
                        calibrationOffset: Number((joint.calibrationOffset + step).toFixed(1)),
                      });
                    }
                    sendServoCommand(joint.id, target);
                  }}
                  className="glass-subtle font-mono-tech rounded-lg px-3 py-2 text-xs font-medium hover:border-[var(--glass-border-strong)] cursor-pointer"
                >
                  {step === 0 ? 'Test Neutral' : step > 0 ? `+${step}° Trim` : `${step}° Trim`}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <MetallicButton variant="glass" onClick={() => sendNeutralPose()}>
                All Neutral
              </MetallicButton>
              {teamVerified && (
                <MetallicButton onClick={() => sendCalibrationUpdate(joint)}>
                  <Send className="h-3.5 w-3.5" />
                  Apply to ESP32
                </MetallicButton>
              )}
            </div>
          </div>
        </GlassCard>
      </div>

      {/* Configurable Mechanical Dimensions */}
      <GlassCard>
        <div className="mb-4">
          <h2 className="font-display text-lg font-semibold">Configurable Mechanical Dimensions</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            These proportions default to an approximation of your Fusion screenshot and scale both
            the 3D model and analytical 2-DOF inverse kinematics live.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              { key: 'thighLength', label: 'Upper Leg (Thigh)', min: 0.45, max: 1.15, step: 0.02 },
              { key: 'shinLength', label: 'Lower Leg (Shin)', min: 0.55, max: 1.35, step: 0.02 },
              { key: 'hipSpacingX', label: 'Hip Track Width', min: 0.85, max: 1.75, step: 0.02 },
              { key: 'hipSpacingZ', label: 'Wheelbase (F–R)', min: 1.25, max: 2.6, step: 0.02 },
              { key: 'neutralBodyHeight', label: 'Stand Height', min: 0.85, max: 1.55, step: 0.02 },
              { key: 'neutralFootOffsetZ', label: 'Foot Fore/Aft Offset', min: -0.55, max: 0.25, step: 0.02 },
              { key: 'footRadius', label: 'Foot Radius', min: 0.07, max: 0.2, step: 0.01 },
              { key: 'bodyWidth', label: 'Body Core Width', min: 0.65, max: 1.35, step: 0.02 },
            ] as const
          ).map((spec) => {
            const val = dims[spec.key];
            const pct = ((val - spec.min) / (spec.max - spec.min)) * 100;
            return (
              <div key={spec.key} className="glass-subtle rounded-xl p-3.5">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">{spec.label}</span>
                  <span className="font-mono-tech font-semibold text-[var(--accent-champagne)]">
                    {val.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={spec.min}
                  max={spec.max}
                  step={spec.step}
                  value={val}
                  onChange={(e) => updateDimensions({ [spec.key]: Number(e.target.value) })}
                  style={{ '--slider-pct': `${pct}%` } as React.CSSProperties}
                  className="robotics-slider"
                />
              </div>
            );
          })}
        </div>
      </GlassCard>
    </div>
  );
};

import React, { Suspense, lazy } from 'react';
import { RotateCcw } from 'lucide-react';
import { useRobotStore } from '@/store/useRobotStore';
import { sendNeutralPose, sendServoCommand } from '@/hooks/useESP32Socket';
import { GlassCard, ModeBadge, SectionHeader } from '@/components/ui/GlassCard';
import { ServoCard } from '@/components/controls/ServoCard';
import { MetallicButton } from '@/components/effects/MotionPrimitives';

const RobotCanvas = lazy(() =>
  import('@/components/robot3d/RobotCanvas').then((m) => ({ default: m.RobotCanvas })),
);

export const ServoControlPage: React.FC = () => {
  const config = useRobotStore((s) => s.config);
  const jointRuntime = useRobotStore((s) => s.jointRuntime);
  const operatingMode = useRobotStore((s) => s.operatingMode);
  const connectionState = useRobotStore((s) => s.connectionState);
  const estopActive = useRobotStore((s) => s.estopActive);
  const selectedJoint = useRobotStore((s) => s.selectedJoint);
  const setSelectedJoint = useRobotStore((s) => s.setSelectedJoint);
  const setHighlightedJoint = useRobotStore((s) => s.setHighlightedJoint);
  const setActivePage = useRobotStore((s) => s.setActivePage);

  const connected = connectionState === 'connected';

  return (
    <div className="space-y-6 pb-8">
      <SectionHeader
        eyebrow="Actuator Control"
        title="8-Servo Control Center"
        description="Command each hip and knee servo independently with hardware-safe angle limits. Adjusting a slider immediately updates the 3D rig and transmits a validated JSON packet when connected."
        action={
          <>
            <ModeBadge
              tone={operatingMode === 'hardware' && connected ? 'ok' : 'sim'}
              label={operatingMode === 'hardware' && connected ? 'Live ESP32 Sync' : 'Simulation Preview'}
            />
            <MetallicButton variant="glass" disabled={estopActive} onClick={() => sendNeutralPose()}>
              <RotateCcw className="h-3.5 w-3.5" />
              Neutral Pose
            </MetallicButton>
          </>
        }
      />

      {/* Synchronized live 3D mini-stage */}
      <GlassCard padding="none" className="relative overflow-hidden">
        <div className="pointer-events-none absolute top-3 left-4 z-10 flex items-center gap-2">
          <span className="glass-subtle font-mono-tech rounded-full px-3 py-1 text-[10px] uppercase tracking-[0.16em] text-[var(--text-secondary)]">
            Hover or select any card below to highlight its 3D joint
          </span>
        </div>
        <div className="h-[300px] w-full">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
                Loading 3D servo rig…
              </div>
            }
          >
            <RobotCanvas compact entranceAnimate={false} />
          </Suspense>
        </div>
      </GlassCard>

      {/* 8 individual joint cards (4 legs × 2 joints) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {config.joints.map((joint) => (
          <ServoCard
            key={joint.id}
            joint={joint}
            runtime={jointRuntime[joint.id]}
            operatingMode={operatingMode}
            connected={connected}
            disabled={estopActive}
            selected={selectedJoint === joint.id}
            onSliderChange={(angle) => sendServoCommand(joint.id, angle)}
            onHoverChange={(hover) => setHighlightedJoint(hover ? joint.id : null)}
            onSelect={() => setSelectedJoint(selectedJoint === joint.id ? null : joint.id)}
            onCalibrate={() => {
              setSelectedJoint(joint.id);
              setActivePage('calibration');
            }}
          />
        ))}
      </div>
    </div>
  );
};

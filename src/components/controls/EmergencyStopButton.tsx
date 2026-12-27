import React from 'react';
import { motion } from 'framer-motion';
import { RotateCcw, ShieldAlert } from 'lucide-react';
import { useRobotStore } from '@/store/useRobotStore';
import { EstopOctagonIcon } from '@/components/ui/CustomIcons';
import { resetEmergencyStop, triggerEmergencyStop } from '@/hooks/useESP32Socket';

interface EmergencyStopButtonProps {
  compact?: boolean;
}

export const EmergencyStopButton: React.FC<EmergencyStopButtonProps> = ({ compact = false }) => {
  const estopActive = useRobotStore((s) => s.estopActive);
  const physicalEstopTriggered = useRobotStore((s) => s.physicalEstopTriggered);

  if (estopActive) {
    return (
      <div className="rounded-2xl border border-[var(--status-danger)]/45 bg-[var(--status-danger-bg)] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--status-danger)] text-white">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-bold text-[var(--status-danger)]">
              EMERGENCY STOP ENGAGED
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {physicalEstopTriggered
                ? 'Physical hardware E-Stop pin is active. Release the physical switch before resetting.'
                : 'All servo and movement commands are locked. Confirm clearance before resetting.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={physicalEstopTriggered}
          onClick={() => resetEmergencyStop()}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--status-ok)]/40 bg-[var(--status-ok-bg)] py-2.5 text-sm font-semibold text-[var(--status-ok)] transition hover:brightness-110 disabled:opacity-45 cursor-pointer"
        >
          <RotateCcw className="h-4 w-4" />
          Reset Emergency Stop
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <motion.button
        type="button"
        whileTap={{ scale: 0.96 }}
        onClick={() => triggerEmergencyStop(false)}
        className={`group relative flex w-full items-center justify-center gap-3 overflow-hidden rounded-2xl border border-red-300/35 bg-gradient-to-b from-[#d94b42] to-[#9b2720] text-white shadow-[0_14px_34px_-10px_rgba(180,42,34,0.85),inset_0_1px_0_rgba(255,255,255,0.28)] transition hover:brightness-110 cursor-pointer ${
          compact ? 'py-3.5 text-sm' : 'py-5 text-base'
        }`}
      >
        <EstopOctagonIcon className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
        <div className="text-left">
          <p className="font-display font-bold tracking-[0.06em] uppercase leading-none">
            Emergency Stop
          </p>
          {!compact && (
            <p className="font-mono-tech mt-1 text-[10px] tracking-[0.14em] text-red-100/80 uppercase">
              Overrides all motion · Press Esc
            </p>
          )}
        </div>
      </motion.button>
      {!compact && (
        <button
          type="button"
          onClick={() => triggerEmergencyStop(true)}
          className="w-full rounded-xl border border-[var(--glass-border)] py-1.5 text-[11px] font-medium text-[var(--text-muted)] transition hover:border-[var(--status-danger)]/40 hover:text-[var(--status-danger)] cursor-pointer"
        >
          E-Stop + Release Servo Torque (PWM Off)
        </button>
      )}
    </div>
  );
};

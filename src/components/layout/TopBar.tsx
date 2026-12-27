import React, { useRef } from 'react';
import { Cpu, Lock, Menu, Radio, RotateCcw } from 'lucide-react';
import { useRobotStore } from '@/store/useRobotStore';
import { SnowGlobeToggle } from '@/components/theme/SnowGlobeToggle';
import { StatusPulse } from '@/components/effects/MotionPrimitives';
import { EstopOctagonIcon, QuadrupedMarkIcon } from '@/components/ui/CustomIcons';
import { disconnectEsp32Socket, resetEmergencyStop, triggerEmergencyStop } from '@/hooks/useESP32Socket';
import { teamLogout } from '@/lib/api';
import { cn, movementLabel } from '@/lib/utils';

interface TopBarProps {
  onOpenMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenMobileMenu }) => {
  const operatingMode = useRobotStore((s) => s.operatingMode);
  const setOperatingMode = useRobotStore((s) => s.setOperatingMode);
  const connectionState = useRobotStore((s) => s.connectionState);
  const currentMovement = useRobotStore((s) => s.currentMovement);
  const estopActive = useRobotStore((s) => s.estopActive);
  const latencyMs = useRobotStore((s) => s.latencyMs);
  const setActivePage = useRobotStore((s) => s.setActivePage);
  const teamVerified = useRobotStore((s) => s.teamVerified);
  const setTeamModalOpen = useRobotStore((s) => s.setTeamModalOpen);
  const lockTeamHardware = useRobotStore((s) => s.lockTeamHardware);

  const mobileTapRef = useRef<number[]>([]);
  const handleMobileLogo = () => {
    const now = Date.now();
    mobileTapRef.current = [...mobileTapRef.current.filter((t) => now - t < 3000), now];
    if (mobileTapRef.current.length >= 5) {
      mobileTapRef.current = [];
      if (!teamVerified) setTeamModalOpen(true);
      return;
    }
    setActivePage('home');
  };

  const handleLock = async () => {
    disconnectEsp32Socket();
    await teamLogout();
    lockTeamHardware();
  };

  return (
    <header className="glass-panel glass-edge-highlight sticky top-3 z-40 flex items-center justify-between gap-2 rounded-2xl px-3 py-2 sm:px-4">
      {/* Left: mobile menu + brand */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="glass-subtle rounded-xl p-2 text-[var(--text-primary)] lg:hidden cursor-pointer"
          aria-label="Open navigation menu"
        >
          <Menu className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={handleMobileLogo}
          className="flex items-center gap-2 lg:hidden cursor-pointer"
        >
          <div className="metallic-fill flex h-8 w-8 items-center justify-center rounded-lg text-[#111]">
            <QuadrupedMarkIcon className="h-5 w-5" />
          </div>
          <span className="font-display text-sm font-bold tracking-tight">
            KINETIC<span className="text-[var(--accent-amber)]">-8</span>
          </span>
        </button>

        {/* Operating mode switch — Hardware Mode stays completely hidden unless 2FA verified */}
        {teamVerified ? (
          <div className="glass-subtle hidden items-center rounded-xl p-1 sm:flex">
            <button
              type="button"
              onClick={() => setOperatingMode('simulation')}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all cursor-pointer',
                operatingMode === 'simulation'
                  ? 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)] border border-[var(--glass-border-strong)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent',
              )}
            >
              <Cpu className="h-3.5 w-3.5" />
              Simulation
            </button>
            <button
              type="button"
              onClick={() => setOperatingMode('hardware')}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all cursor-pointer',
                operatingMode === 'hardware'
                  ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok)] border border-[var(--status-ok)]/30'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent',
              )}
            >
              <Radio className="h-3.5 w-3.5" />
              Hardware
            </button>
          </div>
        ) : (
          <div className="glass-subtle hidden items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--accent-amber)] sm:flex">
            <Cpu className="h-3.5 w-3.5" />
            Simulation
          </div>
        )}

        {/* Live movement pill */}
        <div className="font-mono-tech hidden items-center gap-2 rounded-xl border border-[var(--glass-border)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] xl:flex">
          <span className="text-[var(--text-muted)]">STATE</span>
          <span className="font-semibold text-[var(--text-primary)]">
            {estopActive ? 'E-STOP' : movementLabel(currentMovement)}
          </span>
        </div>
      </div>

      {/* Right: Verified-only Hardware indicator + Lock button, Snow Globe theme switcher, E-Stop */}
      <div className="flex items-center gap-2">
        {teamVerified && (
          <>
            <button
              type="button"
              onClick={() => setActivePage('connection')}
              className="glass-subtle hidden items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition hover:border-[var(--glass-border-strong)] md:flex cursor-pointer"
            >
              <StatusPulse
                color={
                  connectionState === 'connected'
                    ? 'ok'
                    : connectionState === 'connecting' || connectionState === 'reconnecting'
                      ? 'warn'
                      : connectionState === 'error'
                        ? 'danger'
                        : 'muted'
                }
                active={connectionState !== 'disconnected'}
              />
              <span className="font-mono-tech text-[11px] text-[var(--text-primary)]">
                {connectionState === 'connected'
                  ? latencyMs !== null
                    ? `ESP32 · ${latencyMs}ms`
                    : 'ESP32 Online'
                  : connectionState === 'reconnecting'
                    ? 'Reconnecting'
                    : connectionState === 'connecting'
                      ? 'Connecting'
                      : 'ESP32 Offline'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleLock}
              title="Lock & hide Hardware Mode"
              className="glass-subtle hidden items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-[var(--accent-amber)] transition hover:border-[var(--glass-border-strong)] sm:flex cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock
            </button>
          </>
        )}

        <SnowGlobeToggle compact showLabel />

        {estopActive ? (
          <button
            type="button"
            onClick={() => resetEmergencyStop()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--status-ok)]/40 bg-[var(--status-ok-bg)] px-3 py-2 text-xs font-semibold text-[var(--status-ok)] transition hover:brightness-110 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Reset E-Stop</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => triggerEmergencyStop(false)}
            title="Emergency Stop (Space + Shift or Esc)"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--status-danger)] px-3 py-2 text-xs font-semibold text-white shadow-[0_8px_22px_-8px_rgba(228,92,82,0.8)] transition hover:brightness-110 active:scale-[0.97] cursor-pointer"
          >
            <EstopOctagonIcon className="h-4 w-4" />
            <span className="hidden sm:inline">E-STOP</span>
          </button>
        )}
      </div>
    </header>
  );
};

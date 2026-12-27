import React, { useRef } from 'react';
import {
  Activity,
  Box,
  Compass,
  History,
  Home,
  LayoutDashboard,
  Lock,
  Settings,
  SlidersHorizontal,
  Star,
  Wifi,
  Wrench,
} from 'lucide-react';
import type { PageId } from '@/types/robot';
import { useRobotStore } from '@/store/useRobotStore';
import { cn } from '@/lib/utils';
import { QuadrupedMarkIcon } from '@/components/ui/CustomIcons';
import { StatusPulse } from '@/components/effects/MotionPrimitives';

export interface NavItem {
  id: PageId;
  label: string;
  short: string;
  icon: React.FC<{ className?: string }>;
  group: 'control' | 'hardware' | 'system';
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', short: 'Home', icon: Home, group: 'control' },
  { id: 'dashboard', label: 'Dashboard', short: 'Dash', icon: LayoutDashboard, group: 'control' },
  { id: 'studio', label: '3D Robot Studio', short: 'Studio', icon: Box, group: 'control' },
  { id: 'movement', label: 'Movement Control', short: 'Move', icon: Compass, group: 'control' },
  { id: 'servos', label: 'Servo Control', short: 'Servos', icon: SlidersHorizontal, group: 'control' },
  { id: 'connection', label: 'ESP32 Connection', short: 'ESP32', icon: Wifi, group: 'hardware' },
  { id: 'calibration', label: 'Calibration', short: 'Calib', icon: Wrench, group: 'hardware' },
  { id: 'diagnostics', label: 'Diagnostics', short: 'Diag', icon: Activity, group: 'hardware' },
  { id: 'history', label: 'Command History', short: 'Logs', icon: History, group: 'system' },
  { id: 'reviews', label: 'Reviews', short: 'Reviews', icon: Star, group: 'system' },
  { id: 'settings', label: 'Settings', short: 'Settings', icon: Settings, group: 'system' },
];

const GROUP_LABELS: Record<NavItem['group'], string> = {
  control: 'Control Suite',
  hardware: 'Hardware & Safety',
  system: 'Platform',
};

interface SidebarProps {
  onNavigate?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ onNavigate }) => {
  const activePage = useRobotStore((s) => s.activePage);
  const setActivePage = useRobotStore((s) => s.setActivePage);
  const connectionState = useRobotStore((s) => s.connectionState);
  const operatingMode = useRobotStore((s) => s.operatingMode);
  const estopActive = useRobotStore((s) => s.estopActive);
  const teamVerified = useRobotStore((s) => s.teamVerified);
  const setTeamModalOpen = useRobotStore((s) => s.setTeamModalOpen);

  // Stealth 5-click trigger on brand logo within 3s opens hidden 2FA gate (zero visible public UI)
  const tapTimesRef = useRef<number[]>([]);
  const handleLogoClick = () => {
    const now = Date.now();
    tapTimesRef.current = [...tapTimesRef.current.filter((t) => now - t < 3000), now];
    if (tapTimesRef.current.length >= 5) {
      tapTimesRef.current = [];
      if (!teamVerified) setTeamModalOpen(true);
      return;
    }
    go('home');
  };

  const go = (id: PageId) => {
    setActivePage(id);
    onNavigate?.();
  };

  // Strictly hide ESP32 Connection nav entry from public visitors
  const visibleItems = NAV_ITEMS.filter((item) => item.id !== 'connection' || teamVerified);

  return (
    <aside className="glass-panel glass-edge-highlight flex h-full w-64 shrink-0 flex-col rounded-3xl p-4">
      {/* Brand header */}
      <button
        type="button"
        onClick={handleLogoClick}
        className="mb-5 flex items-center gap-3 rounded-2xl p-2 text-left transition hover:bg-white/5 cursor-pointer"
      >
        <div className="metallic-fill flex h-10 w-10 items-center justify-center rounded-xl text-[#111] shadow-[0_8px_22px_-8px_rgba(212,155,75,0.6)]">
          <QuadrupedMarkIcon className="h-6 w-6" />
        </div>
        <div>
          <p className="font-display text-base font-bold tracking-tight text-[var(--text-primary)] leading-none">
            KINETIC<span className="text-[var(--accent-amber)]">-8</span>
          </p>
          <p className="font-mono-tech mt-1 text-[9px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
            8-Servo Quadruped
          </p>
        </div>
      </button>

      {/* Navigation groups */}
      <nav className="flex-1 space-y-5 overflow-y-auto pr-1" aria-label="Main navigation">
        {(['control', 'hardware', 'system'] as const).map((group) => (
          <div key={group}>
            <p className="font-mono-tech mb-2 px-3 text-[10px] uppercase tracking-[0.18em] text-[var(--text-muted)]">
              {GROUP_LABELS[group]}
            </p>
            <div className="space-y-1">
              {visibleItems.filter((i) => i.group === group).map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => go(item.id)}
                    className={cn(
                      'group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all cursor-pointer',
                      active
                        ? 'bg-[var(--accent-amber-soft)] text-[var(--text-primary)] border border-[var(--glass-border-strong)] shadow-[inset_0_1px_0_rgba(255,244,224,0.08)]'
                        : 'border border-transparent text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)]',
                    )}
                  >
                    <Icon
                      className={cn(
                        'h-4 w-4 shrink-0 transition-colors',
                        active
                          ? 'text-[var(--accent-amber)]'
                          : 'text-[var(--text-muted)] group-hover:text-[var(--text-primary)]',
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                    {item.id === 'connection' && (
                      <span className="ml-auto">
                        <StatusPulse
                          color={
                            connectionState === 'connected'
                              ? 'ok'
                              : connectionState === 'connecting' || connectionState === 'reconnecting'
                                ? 'warn'
                                : 'muted'
                          }
                          active={connectionState !== 'disconnected'}
                        />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom status summary card */}
      <div className="glass-subtle mt-4 rounded-2xl p-3">
        <div className="flex items-center justify-between">
          <span className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
            Status
          </span>
          <StatusPulse
            color={
              estopActive
                ? 'danger'
                : teamVerified && operatingMode === 'hardware' && connectionState === 'connected'
                  ? 'ok'
                  : 'sim'
            }
          />
        </div>
        <p className="mt-1 text-xs font-semibold text-[var(--text-primary)]">
          {estopActive
            ? 'E-Stop Engaged'
            : !teamVerified || operatingMode === 'simulation'
              ? 'Simulation Active'
              : connectionState === 'connected'
                ? 'Hardware Online'
                : 'Hardware Ready'}
        </p>
        {teamVerified && (
          <p className="font-mono-tech mt-0.5 flex items-center gap-1 text-[10px] text-[var(--accent-amber)]">
            <Lock className="h-2.5 w-2.5" />
            2FA Operator Verified
          </p>
        )}
      </div>
    </aside>
  );
};

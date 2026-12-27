import React from 'react';
import {
  Activity,
  Battery,
  Clock,
  Cpu,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { useRobotStore } from '@/store/useRobotStore';
import { GlassCard, ModeBadge, SectionHeader } from '@/components/ui/GlassCard';
import { SpotlightCard } from '@/components/effects/SpotlightCard';
import { StatusPulse } from '@/components/effects/MotionPrimitives';
import {
  cn,
  formatAngle,
  formatBytes,
  formatTimestamp,
  formatUptime,
  movementLabel,
  rssiToQualityLabel,
} from '@/lib/utils';

export const DashboardPage: React.FC = () => {
  const operatingMode = useRobotStore((s) => s.operatingMode);
  const connectionState = useRobotStore((s) => s.connectionState);
  const telemetry = useRobotStore((s) => s.telemetry);
  const latencyMs = useRobotStore((s) => s.latencyMs);
  const currentMovement = useRobotStore((s) => s.currentMovement);
  const gait = useRobotStore((s) => s.gait);
  const speed = useRobotStore((s) => s.speed);
  const estopActive = useRobotStore((s) => s.estopActive);
  const config = useRobotStore((s) => s.config);
  const jointRuntime = useRobotStore((s) => s.jointRuntime);
  const commandHistory = useRobotStore((s) => s.commandHistory);
  const simStartedAt = useRobotStore((s) => s.simStartedAt);
  const setActivePage = useRobotStore((s) => s.setActivePage);
  const teamVerified = useRobotStore((s) => s.teamVerified);

  const isHwLive = teamVerified && connectionState === 'connected' && telemetry !== null;
  const batteryPct = isHwLive ? telemetry.batteryPercent : null;
  const batteryV = isHwLive ? telemetry.batteryVoltage : null;
  const wifiRssi = isHwLive ? telemetry.wifiRssi : null;
  const uptimeMs = isHwLive ? telemetry.uptimeMs : Date.now() - simStartedAt;

  return (
    <div className="space-y-6 pb-8">
      <SectionHeader
        eyebrow="Telemetry & Readiness"
        title="Robot Dashboard"
        description={
          isHwLive
            ? 'Displaying live telemetry frames streamed directly from your connected ESP32.'
            : 'No physical ESP32 connected — hardware telemetry fields remain empty rather than showing fabricated numbers.'
        }
        action={
          <ModeBadge
            tone={isHwLive ? 'ok' : 'sim'}
            icon={<StatusPulse color={isHwLive ? 'ok' : 'sim'} />}
            label={isHwLive ? 'Live ESP32 Telemetry' : 'Simulation · No HW Data'}
          />
        }
      />

      {/* Top KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SpotlightCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              ESP32 Link
            </span>
            <Wifi className="h-4 w-4 text-[var(--accent-amber)]" />
          </div>
          <p className="font-display mt-2 text-2xl font-semibold capitalize">
            {connectionState}
          </p>
          <p className="font-mono-tech mt-1 text-[11px] text-[var(--text-secondary)]">
            {isHwLive && wifiRssi !== null
              ? `${wifiRssi} dBm · ${rssiToQualityLabel(wifiRssi)}`
              : 'Wi-Fi RSSI unavailable'}
          </p>
        </SpotlightCard>

        <SpotlightCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Battery Pack
            </span>
            <Battery className="h-4 w-4 text-[var(--accent-champagne)]" />
          </div>
          <p className="font-display mt-2 text-2xl font-semibold">
            {batteryPct !== null ? `${batteryPct.toFixed(0)}%` : '—'}
          </p>
          <p className="font-mono-tech mt-1 text-[11px] text-[var(--text-secondary)]">
            {batteryV !== null
              ? `${batteryV.toFixed(2)} V (ADC live)`
              : isHwLive
                ? 'ADC sensor disabled in firmware'
                : 'Awaiting hardware sensor'}
          </p>
        </SpotlightCard>

        <SpotlightCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Active Motion
            </span>
            <Activity className="h-4 w-4 text-[var(--accent-amber)]" />
          </div>
          <p className="font-display mt-2 text-2xl font-semibold">
            {estopActive ? 'E-STOP' : movementLabel(currentMovement)}
          </p>
          <p className="font-mono-tech mt-1 text-[11px] text-[var(--text-secondary)]">
            Gait: {gait.toUpperCase()} · Speed {speed}% · {operatingMode.toUpperCase()}
          </p>
        </SpotlightCard>

        <SpotlightCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              {isHwLive ? 'ESP32 Uptime' : 'Session Uptime'}
            </span>
            <Clock className="h-4 w-4 text-[var(--accent-champagne)]" />
          </div>
          <p className="font-mono-tech mt-2 text-2xl font-semibold">{formatUptime(uptimeMs)}</p>
          <p className="font-mono-tech mt-1 text-[11px] text-[var(--text-secondary)]">
            {latencyMs !== null ? `Ping ${latencyMs} ms` : 'RTT unmeasured'} · Heap{' '}
            {isHwLive ? formatBytes(telemetry.freeHeapBytes) : '—'}
          </p>
        </SpotlightCard>
      </div>

      {/* Robot Health & Mode strip */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <GlassCard className="flex items-center gap-4 lg:col-span-2">
          <div
            className={cn(
              'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl',
              estopActive
                ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                : isHwLive && telemetry.servoDriverReady
                  ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                  : 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]',
            )}
          >
            {estopActive ? (
              <ShieldAlert className="h-6 w-6" />
            ) : (
              <ShieldCheck className="h-6 w-6" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Robot Health Summary
            </p>
            <p className="font-display mt-0.5 text-lg font-semibold">
              {estopActive
                ? 'Safety Lock Active — Outputs Halted'
                : isHwLive
                  ? telemetry.servoDriverReady
                    ? `Healthy · Driver ${telemetry.servoDriverType.toUpperCase()} Ready`
                    : 'Driver Warning — Check PCA9685 / Power Rail'
                  : 'Simulation Ready — Kinematics Validated'}
            </p>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {isHwLive
                ? telemetry.feedbackAvailable
                  ? 'Closed-loop joint feedback available.'
                  : 'Standard open-loop PWM servos: confirmed values reflect ESP32 command ACKs, not shaft encoders.'
                : 'Switch to Hardware Mode and connect to your ESP32 WebSocket to stream real robot telemetry.'}
            </p>
          </div>
        </GlassCard>

        <GlassCard className="flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Operating Mode
            </span>
            {operatingMode === 'hardware' ? (
              <Radio className="h-4 w-4 text-[var(--status-ok)]" />
            ) : (
              <Cpu className="h-4 w-4 text-[var(--accent-amber)]" />
            )}
          </div>
          <p className="font-display mt-2 text-xl font-semibold capitalize">{operatingMode} Mode</p>
          {teamVerified && (
            <button
              type="button"
              onClick={() => setActivePage('connection')}
              className="font-mono-tech mt-3 text-left text-[11px] uppercase tracking-[0.14em] text-[var(--accent-amber)] hover:underline cursor-pointer"
            >
              Configure ESP32 link →
            </button>
          )}
        </GlassCard>
      </div>

      {/* 8 Servo Status Overview */}
      <GlassCard>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold">8-Servo Status Matrix</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Target angles versus hardware-acknowledged angles across all four legs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActivePage('servos')}
            className="glass-subtle rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--glass-border-strong)] cursor-pointer"
          >
            Open Control Panel
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {config.joints.map((joint) => {
            const rt = jointRuntime[joint.id];
            const span = Math.max(1, joint.maxAngle - joint.minAngle);
            const pct = Math.min(100, Math.max(0, ((rt.commandedAngle - joint.minAngle) / span) * 100));
            return (
              <div key={joint.id} className="glass-subtle rounded-xl p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {joint.label}
                  </span>
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full',
                      rt.lastError
                        ? 'bg-[var(--status-danger)]'
                        : rt.lastAckAt && isHwLive
                          ? 'bg-[var(--status-ok)]'
                          : 'bg-[var(--accent-amber)]/70',
                    )}
                  />
                </div>
                <div className="font-mono-tech mt-2 flex items-baseline justify-between">
                  <span className="text-lg font-semibold">{formatAngle(rt.commandedAngle)}</span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {isHwLive ? `ACK ${formatAngle(rt.confirmedAngle)}` : 'SIM'}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                  <div
                    className="metallic-fill h-full rounded-full transition-all duration-150"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="font-mono-tech mt-1.5 text-[10px] text-[var(--text-muted)]">
                  [{joint.minAngle}° – {joint.maxAngle}°] · CH {joint.pcaChannel}
                </p>
              </div>
            );
          })}
        </div>
      </GlassCard>

      {/* Recent Command History */}
      <GlassCard>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">Recent Commands & Telemetry Log</h2>
          <button
            type="button"
            onClick={() => setActivePage('history')}
            className="font-mono-tech text-[11px] uppercase tracking-[0.14em] text-[var(--accent-amber)] hover:underline cursor-pointer"
          >
            View full log →
          </button>
        </div>

        {commandHistory.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--text-muted)]">
            No commands issued yet. Move the robot or adjust a servo slider to record entries here.
          </p>
        ) : (
          <div className="divide-y divide-[var(--glass-border)]">
            {commandHistory.slice(0, 8).map((entry) => (
              <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono-tech text-[10px] text-[var(--text-muted)] shrink-0">
                    {formatTimestamp(entry.timestamp)}
                  </span>
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    {entry.summary}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {entry.latencyMs !== undefined && (
                    <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                      {entry.latencyMs}ms
                    </span>
                  )}
                  <ModeBadge
                    tone={
                      entry.status === 'acknowledged'
                        ? 'ok'
                        : entry.status === 'error' || entry.status === 'timeout' || entry.status === 'rejected'
                          ? 'danger'
                          : entry.status === 'simulated'
                            ? 'sim'
                            : 'warn'
                    }
                    label={entry.status}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};

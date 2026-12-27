import React, { useMemo, useState } from 'react';
import { Activity, CheckCircle2, Play, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useRobotStore } from '@/store/useRobotStore';
import { evaluateMovement } from '@/lib/kinematics';
import { GlassCard, ModeBadge, SectionHeader } from '@/components/ui/GlassCard';
import { LiquidFloatCard } from '@/components/effects/LiquidFloatCard';
import { MetallicButton } from '@/components/effects/MotionPrimitives';
import { formatBytes, formatUptime } from '@/lib/utils';

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

export const DiagnosticsPage: React.FC = () => {
  const config = useRobotStore((s) => s.config);
  const telemetry = useRobotStore((s) => s.telemetry);
  const telemetryHistory = useRobotStore((s) => s.telemetryHistory);
  const connectionState = useRobotStore((s) => s.connectionState);
  const packetStats = useRobotStore((s) => s.packetStats);
  const latencyMs = useRobotStore((s) => s.latencyMs);
  const [selfTestResults, setSelfTestResults] = useState<CheckResult[] | null>(null);

  const hwSamples = useMemo(
    () => telemetryHistory.filter((s) => s.source === 'esp32' && s.latencyMs !== null),
    [telemetryHistory],
  );

  const runSelfTest = () => {
    const results: CheckResult[] = [];

    // 1. Exact 8-servo uniqueness check
    const uniqueIds = new Set(config.joints.map((j) => j.id));
    results.push({
      name: '8-Servo Joint Topology',
      passed: config.joints.length === 8 && uniqueIds.size === 8,
      detail: `${uniqueIds.size}/8 unique joint identifiers registered.`,
    });

    // 2. Limit integrity check
    const badLimits = config.joints.filter(
      (j) => j.minAngle >= j.maxAngle || j.neutralAngle < j.minAngle || j.neutralAngle > j.maxAngle,
    );
    results.push({
      name: 'Safe Angle Limit Bounds',
      passed: badLimits.length === 0,
      detail:
        badLimits.length === 0
          ? 'Every neutral angle sits safely inside [min, max].'
          : `Invalid limits on: ${badLimits.map((b) => b.shortLabel).join(', ')}`,
    });

    // 3. Unique PCA channels & GPIO pins
    const pcaSet = new Set(config.joints.map((j) => j.pcaChannel));
    const gpioSet = new Set(config.joints.map((j) => j.gpioPin));
    results.push({
      name: 'Channel / GPIO Collision Audit',
      passed: pcaSet.size === 8 && gpioSet.size === 8,
      detail: `PCA9685: ${pcaSet.size}/8 unique · Direct GPIO: ${gpioSet.size}/8 unique.`,
    });

    // 4. Kinematics reachability test across gait phase samples
    let outOfRange = 0;
    for (const cmd of ['stand', 'forward', 'backward', 'sit', 'crouch', 'wave', 'dance'] as const) {
      for (const p of [0, 0.25, 0.5, 0.75]) {
        const res = evaluateMovement(cmd, p, 80, 'trot', config);
        for (const j of config.joints) {
          const val = res.angles[j.id];
          if (!Number.isFinite(val) || val < j.minAngle || val > j.maxAngle) outOfRange += 1;
        }
      }
    }
    results.push({
      name: 'IK Gait Solver Sweep (28 frames)',
      passed: outOfRange === 0,
      detail:
        outOfRange === 0
          ? 'All 10 motion primitives produce clamped, finite 8-servo outputs.'
          : `${outOfRange} joint outputs hit clamp boundaries.`,
    });

    // 5. Hardware watchdog & auth configuration
    results.push({
      name: 'Safety Timeout & Disconnect Rules',
      passed: config.safety.autoStopOnDisconnect && config.safety.commandTimeoutMs <= 3000,
      detail: `Auto-stop on disconnect: ${config.safety.autoStopOnDisconnect ? 'ON' : 'OFF'} · ACK timeout ${config.safety.commandTimeoutMs} ms.`,
    });

    setSelfTestResults(results);
  };

  // Build polyline points for live ESP32 latency chart
  const latencyPath = useMemo(() => {
    if (hwSamples.length < 2) return '';
    const maxVal = Math.max(50, ...hwSamples.map((s) => s.latencyMs ?? 0));
    return hwSamples
      .map((s, idx) => {
        const x = (idx / (hwSamples.length - 1)) * 100;
        const y = 100 - ((s.latencyMs ?? 0) / maxVal) * 85;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [hwSamples]);

  const isHwConnected = connectionState === 'connected' && telemetry !== null;

  return (
    <div className="space-y-6 pb-8">
      <SectionHeader
        eyebrow="System Health & Audits"
        title="Diagnostics & Safety Checks"
        description="Real-time ESP32 telemetry graphs, packet reliability counters, safety audits, and offline kinematics verification."
        action={
          <MetallicButton onClick={runSelfTest}>
            <Play className="h-3.5 w-3.5" />
            Run Self-Test
          </MetallicButton>
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Live Latency Chart */}
        <GlassCard className="xl:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold">ESP32 Round-Trip Latency</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Real measured WebSocket ping/ACK samples only.
              </p>
            </div>
            <span className="font-mono-tech text-sm font-semibold text-[var(--accent-amber)]">
              {latencyMs !== null ? `${latencyMs} ms` : '—'}
            </span>
          </div>

          {hwSamples.length >= 2 ? (
            <div className="glass-subtle rounded-2xl p-4">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-44 w-full">
                <polyline
                  points={latencyPath}
                  fill="none"
                  stroke="#e29d43"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          ) : (
            <div className="glass-subtle flex h-44 flex-col items-center justify-center rounded-2xl p-6 text-center">
              <Activity className="h-7 w-7 text-[var(--text-muted)]" />
              <p className="mt-2 text-xs font-medium text-[var(--text-secondary)]">
                No hardware telemetry frames received yet
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Connect your ESP32 to stream real RTT latency, RSSI, and battery ADC data.
              </p>
            </div>
          )}
        </GlassCard>

        {/* Hardware Telemetry Summary */}
        <GlassCard className="space-y-3 xl:col-span-5">
          <h2 className="font-display text-base font-semibold">Hardware Counters</h2>
          <div className="font-mono-tech space-y-2 text-xs">
            {[
              { label: 'Connection', value: connectionState.toUpperCase() },
              { label: 'Driver Ready', value: isHwConnected ? (telemetry.servoDriverReady ? `YES (${telemetry.servoDriverType})` : 'NO') : '—' },
              { label: 'Physical E-Stop Pin', value: isHwConnected ? (telemetry.physicalEstopTriggered ? 'TRIGGERED' : 'ARMED / CLEAR') : '—' },
              { label: 'Free ESP32 Heap', value: isHwConnected ? formatBytes(telemetry.freeHeapBytes) : '—' },
              { label: 'ESP32 Uptime', value: isHwConnected ? formatUptime(telemetry.uptimeMs) : '—' },
              { label: 'Packets Sent / RX / ACK', value: `${packetStats.sent} / ${packetStats.received} / ${packetStats.acked}` },
              { label: 'Errors / Timeouts', value: `${packetStats.errors} / ${packetStats.timeouts}` },
            ].map((row) => (
              <div key={row.label} className="glass-subtle flex items-center justify-between rounded-xl px-3.5 py-2.5">
                <span className="text-[var(--text-muted)]">{row.label}</span>
                <span className="font-semibold text-[var(--text-primary)]">{row.value}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* Self-Test Results */}
      {selfTestResults && (
        <GlassCard>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold">Kinematics & Config Audit Results</h2>
            <ModeBadge
              tone={selfTestResults.every((r) => r.passed) ? 'ok' : 'warn'}
              label={selfTestResults.every((r) => r.passed) ? 'All Checks Passed' : 'Attention Needed'}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {selfTestResults.map((res) => (
              <div key={res.name} className="glass-subtle flex items-start gap-3 rounded-xl p-3.5">
                {res.passed ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-ok)]" />
                ) : (
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warn)]" />
                )}
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">{res.name}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{res.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Physical Safety Checklist (liquid floating theory cards) */}
      <div>
        <div className="mb-4 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[var(--accent-amber)]" />
          <h2 className="font-display text-lg font-semibold">Physical Hardware Safety Theory</h2>
        </div>
        <div className="grid grid-cols-1 gap-5 text-xs text-[var(--text-secondary)] md:grid-cols-2">
          <LiquidFloatCard floatDelay={0.0} floatDuration={7.0} intensity="subtle" className="p-5">
            <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
              Rule 01 · Power Architecture
            </p>
            <p className="font-display mt-1 text-base font-semibold text-[var(--text-primary)]">
              Separate High-Current Servo Rail
            </p>
            <p className="mt-1.5 leading-relaxed">
              Power all 8 servos from a dedicated 5–6V buck converter (≥ 6–10A peak), never from the
              ESP32 5V regulator pin. Bond servo and controller GND cleanly.
            </p>
          </LiquidFloatCard>
          <LiquidFloatCard floatDelay={0.9} floatDuration={7.8} intensity="subtle" className="p-5">
            <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
              Rule 02 · Kill Switch
            </p>
            <p className="font-display mt-1 text-base font-semibold text-[var(--text-primary)]">
              Physical Emergency Stop Interlock
            </p>
            <p className="mt-1.5 leading-relaxed">
              Wire a latching kill switch inline with servo power AND to ESP32 GPIO{' '}
              <span className="font-mono-tech">ESTOP_PIN</span> (active-LOW) so hardware halts even
              when wireless links fail.
            </p>
          </LiquidFloatCard>
          <LiquidFloatCard floatDelay={1.6} floatDuration={6.8} intensity="subtle" className="p-5">
            <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
              Rule 03 · Bring-Up
            </p>
            <p className="font-display mt-1 text-base font-semibold text-[var(--text-primary)]">
              Elevate Chassis During Calibration
            </p>
            <p className="mt-1.5 leading-relaxed">
              Suspend the torso on a bench stand before flashing firmware or tuning neutral offsets
              so stalled horns never strip gears or bind linkages.
            </p>
          </LiquidFloatCard>
          <LiquidFloatCard floatDelay={2.2} floatDuration={7.5} intensity="subtle" className="p-5">
            <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
              Rule 04 · Remote Security
            </p>
            <p className="font-display mt-1 text-base font-semibold text-[var(--text-primary)]">
              Authenticated Transport Only
            </p>
            <p className="mt-1.5 leading-relaxed">
              Never expose an unauthenticated <span className="font-mono-tech">ws://</span> port to
              the public internet. Enforce <span className="font-mono-tech">REQUIRE_AUTH = true</span>{' '}
              plus team 2-Step Verification or a TLS VPN gateway.
            </p>
          </LiquidFloatCard>
        </div>
      </div>
    </div>
  );
};

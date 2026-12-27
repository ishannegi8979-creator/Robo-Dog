import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crown,
  KeyRound,
  Lock,
  Plug,
  PlugZap,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserPlus,
  Wifi,
} from 'lucide-react';
import { useRobotStore } from '@/store/useRobotStore';
import { connectEsp32Socket, disconnectEsp32Socket } from '@/hooks/useESP32Socket';
import {
  addTeamMember,
  fetchActiveTeamSessions,
  fetchTeamAuditLogs,
  fetchTeamMembers,
  regenerateTeamRecoveryCodes,
  removeTeamMember,
  revokeAllTeamSessions,
  revokeTeamSession,
  teamLogout,
  unlockTeamMember,
  type ActiveTeamSessionRow,
  type AuditLogRow,
  type ManagedTeamMember,
} from '@/lib/api';
import { formatPacketExample, validateWsUrl } from '@/lib/protocol';
import { GlassCard, ModeBadge, SectionHeader } from '@/components/ui/GlassCard';
import { MetallicButton, StatusPulse } from '@/components/effects/MotionPrimitives';
import { downloadTextFile, formatUptime, rssiToQualityLabel } from '@/lib/utils';

export const ConnectionPage: React.FC = () => {
  const wsUrl = useRobotStore((s) => s.wsUrl);
  const setWsUrl = useRobotStore((s) => s.setWsUrl);
  const authToken = useRobotStore((s) => s.authToken);
  const setAuthToken = useRobotStore((s) => s.setAuthToken);
  const autoReconnect = useRobotStore((s) => s.autoReconnect);
  const setAutoReconnect = useRobotStore((s) => s.setAutoReconnect);
  const connectionState = useRobotStore((s) => s.connectionState);
  const authenticated = useRobotStore((s) => s.authenticated);
  const authRequired = useRobotStore((s) => s.authRequired);
  const lastError = useRobotStore((s) => s.lastError);
  const latencyMs = useRobotStore((s) => s.latencyMs);
  const packetStats = useRobotStore((s) => s.packetStats);
  const telemetry = useRobotStore((s) => s.telemetry);
  const setOperatingMode = useRobotStore((s) => s.setOperatingMode);
  const config = useRobotStore((s) => s.config);
  const updateSafety = useRobotStore((s) => s.updateSafety);
  const teamMember = useRobotStore((s) => s.teamMember);
  const teamSessionExpiresAt = useRobotStore((s) => s.teamSessionExpiresAt);
  const teamRemainingRecoveryCodes = useRobotStore((s) => s.teamRemainingRecoveryCodes);
  const lockTeamHardware = useRobotStore((s) => s.lockTeamHardware);
  const pushToast = useRobotStore((s) => s.pushToast);

  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [rotateCode, setRotateCode] = useState('');
  const [rotatedCodes, setRotatedCodes] = useState<string[] | null>(null);

  // Owner-only Team Member Management
  const isOwner = teamMember?.role === 'admin_operator';
  const [members, setMembers] = useState<ManagedTeamMember[]>([]);
  const [activeSessions, setActiveSessions] = useState<ActiveTeamSessionRow[]>([]);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberPassword, setMemberPassword] = useState('');
  const [memberTeamCode, setMemberTeamCode] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [newMemberBundle, setNewMemberBundle] = useState<{
    email: string;
    manualSecret: string;
    qrDataUrl: string;
    recoveryCodes: string[];
  } | null>(null);

  const loadAudit = useCallback(async () => {
    try {
      setAuditError(null);
      const logs = await fetchTeamAuditLogs();
      setAuditLogs(logs);
    } catch (err) {
      setAuditError((err as Error).message);
    }
  }, []);

  const loadMembers = useCallback(async () => {
    if (!isOwner) return;
    try {
      const [list, sess] = await Promise.all([fetchTeamMembers(), fetchActiveTeamSessions()]);
      setMembers(list);
      setActiveSessions(sess);
    } catch {
      // handled silently if non-owner
    }
  }, [isOwner]);

  useEffect(() => {
    loadAudit();
    loadMembers();
  }, [loadAudit, loadMembers]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingMember(true);
    try {
      const res = await addTeamMember({
        teamCode: memberTeamCode.trim(),
        username: memberName.trim(),
        email: memberEmail.trim(),
        password: memberPassword,
      });
      setNewMemberBundle({
        email: res.member.email,
        manualSecret: res.manualSecret,
        qrDataUrl: res.qrDataUrl,
        recoveryCodes: res.recoveryCodes,
      });
      setMemberName('');
      setMemberEmail('');
      setMemberPassword('');
      setMemberTeamCode('');
      pushToast('Team member added', `Hand the one-time 2FA setup QR to ${res.member.email}.`, 'success');
      await Promise.all([loadMembers(), loadAudit()]);
    } catch (err) {
      pushToast('Could not add member', (err as Error).message, 'error');
    } finally {
      setAddingMember(false);
    }
  };

  const handleRemoveMember = async (m: ManagedTeamMember) => {
    try {
      await removeTeamMember(m.id);
      pushToast('Member removed', `${m.email} revoked immediately.`, 'info');
      await Promise.all([loadMembers(), loadAudit()]);
    } catch (err) {
      pushToast('Remove failed', (err as Error).message, 'error');
    }
  };

  const handleUnlockMember = async (m: ManagedTeamMember) => {
    try {
      await unlockTeamMember(m.id);
      pushToast('Account unlocked', `${m.email} can retry sign-in.`, 'success');
      await Promise.all([loadMembers(), loadAudit()]);
    } catch (err) {
      pushToast('Unlock failed', (err as Error).message, 'error');
    }
  };

  const handleRevokeSession = async (jti: string) => {
    try {
      await revokeTeamSession(jti);
      pushToast('Session revoked', 'Target device has been signed out.', 'info');
      await Promise.all([loadMembers(), loadAudit()]);
    } catch (err) {
      pushToast('Revoke failed', (err as Error).message, 'error');
    }
  };

  const handlePanicRevokeAll = async () => {
    try {
      await revokeAllTeamSessions();
      disconnectEsp32Socket();
      lockTeamHardware();
    } catch (err) {
      pushToast('Panic revoke failed', (err as Error).message, 'error');
    }
  };

  const handleLockAndHide = async () => {
    disconnectEsp32Socket();
    await teamLogout();
    lockTeamHardware();
  };

  const handleRotateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const codes = await regenerateTeamRecoveryCodes(rotateCode.trim());
      setRotatedCodes(codes);
      setRotateCode('');
      pushToast('Recovery codes rotated', 'Download the 8 new single-use codes now.', 'success');
      await loadAudit();
    } catch (err) {
      pushToast('Rotation rejected', (err as Error).message, 'error');
    }
  };

  const remainingMs = teamSessionExpiresAt ? Math.max(0, teamSessionExpiresAt - Date.now()) : 0;

  const check = validateWsUrl(wsUrl);
  const isConnected = connectionState === 'connected' || connectionState === 'authenticating';

  return (
    <div className="space-y-6 pb-8">
      <SectionHeader
        eyebrow="Hardware Link"
        title="ESP32 WebSocket Connection"
        description="Direct browser-to-ESP32 JSON control over WebSockets (no fake connectivity). Connect to the robot's SoftAP (ws://192.168.4.1/ws) or local LAN IP."
        action={
          <ModeBadge
            tone={
              connectionState === 'connected'
                ? 'ok'
                : connectionState === 'error'
                  ? 'danger'
                  : connectionState === 'connecting' || connectionState === 'reconnecting'
                    ? 'warn'
                    : 'neutral'
            }
            icon={
              <StatusPulse
                color={
                  connectionState === 'connected'
                    ? 'ok'
                    : connectionState === 'error'
                      ? 'danger'
                      : 'warn'
                }
                active={connectionState !== 'disconnected'}
              />
            }
            label={connectionState}
          />
        }
      />

      {check.mixedContentRisk && (
        <div className="flex items-start gap-3 rounded-2xl border border-[var(--status-warn)]/40 bg-[var(--status-warn-bg)] p-4 text-xs">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warn)]" />
          <div>
            <p className="font-semibold text-[var(--status-warn)]">HTTPS Mixed-Content Constraint</p>
            <p className="mt-0.5 text-[var(--text-secondary)]">
              This page is loaded over <span className="font-mono-tech">https://</span>, so browsers
              block plain <span className="font-mono-tech">ws://</span> sockets. Run locally on{' '}
              <span className="font-mono-tech">http://localhost:5173</span> on the robot&apos;s Wi-Fi, or
              expose the ESP32 behind a TLS <span className="font-mono-tech">wss://</span> authenticated gateway.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Connection form */}
        <GlassCard className="space-y-5 xl:col-span-7">
          <div>
            <label
              htmlFor="esp32-url"
              className="font-mono-tech mb-1.5 block text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]"
            >
              ESP32 WebSocket Endpoint
            </label>
            <input
              id="esp32-url"
              type="text"
              value={wsUrl}
              onChange={(e) => setWsUrl(e.target.value)}
              placeholder="ws://192.168.4.1/ws"
              className="robotics-input font-mono-tech w-full rounded-xl px-4 py-3 text-sm outline-none"
            />
            {!check.valid && (
              <p className="mt-1.5 text-xs text-[var(--status-danger)]">{check.error}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="esp32-token"
              className="font-mono-tech mb-1.5 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]"
            >
              <KeyRound className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
              Control Session Token (matches ESP32 config.h)
            </label>
            <input
              id="esp32-token"
              type="password"
              value={authToken}
              onChange={(e) => setAuthToken(e.target.value)}
              placeholder="Optional when REQUIRE_AUTH = false on local bench AP"
              className="robotics-input font-mono-tech w-full rounded-xl px-4 py-3 text-sm outline-none"
            />
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Token is kept in memory only and never persisted to localStorage.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="glass-subtle flex items-center justify-between rounded-xl px-4 py-3 text-xs cursor-pointer">
              <span>Automatic reconnection</span>
              <input
                type="checkbox"
                checked={autoReconnect}
                onChange={(e) => setAutoReconnect(e.target.checked)}
                className="h-4 w-4 accent-[#e29d43]"
              />
            </label>
            <label className="glass-subtle flex items-center justify-between rounded-xl px-4 py-3 text-xs">
              <span>Timeout (ms)</span>
              <input
                type="number"
                min={1500}
                max={20000}
                step={500}
                value={config.safety.wsConnectTimeoutMs}
                onChange={(e) =>
                  updateSafety({ wsConnectTimeoutMs: Number(e.target.value) || 5000 })
                }
                className="robotics-input font-mono-tech w-20 rounded-lg px-2 py-1 text-right text-xs outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!isConnected ? (
              <MetallicButton
                disabled={!check.valid}
                onClick={() => {
                  setOperatingMode('hardware');
                  connectEsp32Socket();
                }}
              >
                <Plug className="h-4 w-4" />
                Connect to ESP32
              </MetallicButton>
            ) : (
              <MetallicButton variant="danger" onClick={() => disconnectEsp32Socket()}>
                <PlugZap className="h-4 w-4" />
                Disconnect
              </MetallicButton>
            )}

            <MetallicButton
              variant="glass"
              onClick={() => setWsUrl('ws://192.168.4.1/ws')}
            >
              Use Default AP (192.168.4.1)
            </MetallicButton>
          </div>

          {lastError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-bg)] p-3.5 text-xs text-[var(--status-danger)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{lastError}</span>
            </div>
          )}

          {connectionState === 'connected' && (
            <div className="flex items-center gap-2.5 rounded-xl border border-[var(--status-ok)]/35 bg-[var(--status-ok-bg)] p-3.5 text-xs text-[var(--status-ok)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                WebSocket active{authRequired ? (authenticated ? ' · Authenticated' : ' · Auth pending') : ' · Local session open'}.
              </span>
            </div>
          )}
        </GlassCard>

        {/* Live socket metrics & packet protocol */}
        <div className="space-y-5 xl:col-span-5">
          <GlassCard>
            <div className="mb-3 flex items-center gap-2">
              <Wifi className="h-4 w-4 text-[var(--accent-amber)]" />
              <h2 className="font-display text-base font-semibold">Link Telemetry</h2>
            </div>
            <div className="grid grid-cols-2 gap-3 font-mono-tech text-xs">
              <div className="glass-subtle rounded-xl p-3">
                <p className="text-[9px] text-[var(--text-muted)]">LATENCY</p>
                <p className="mt-1 text-lg font-semibold">
                  {latencyMs !== null ? `${latencyMs} ms` : '—'}
                </p>
              </div>
              <div className="glass-subtle rounded-xl p-3">
                <p className="text-[9px] text-[var(--text-muted)]">WIFI RSSI</p>
                <p className="mt-1 text-lg font-semibold">
                  {telemetry?.wifiRssi !== undefined && telemetry.wifiRssi !== null
                    ? `${telemetry.wifiRssi} dBm`
                    : '—'}
                </p>
                <p className="text-[10px] text-[var(--text-muted)]">
                  {rssiToQualityLabel(telemetry?.wifiRssi)}
                </p>
              </div>
              <div className="glass-subtle rounded-xl p-3">
                <p className="text-[9px] text-[var(--text-muted)]">TX / RX / ACK</p>
                <p className="mt-1 text-sm font-semibold">
                  {packetStats.sent} / {packetStats.received} / {packetStats.acked}
                </p>
              </div>
              <div className="glass-subtle rounded-xl p-3">
                <p className="text-[9px] text-[var(--text-muted)]">ERR / TIMEOUT</p>
                <p className="mt-1 text-sm font-semibold">
                  {packetStats.errors} / {packetStats.timeouts}
                </p>
              </div>
            </div>
          </GlassCard>

          <GlassCard>
            <h2 className="font-display mb-2 text-base font-semibold">Shared JSON Protocol</h2>
            <p className="mb-3 text-xs text-[var(--text-secondary)]">
              Both the React platform and <span className="font-mono-tech">firmware/esp32_quadruped</span>{' '}
              share these exact schemas:
            </p>
            <pre className="robotics-code font-mono-tech overflow-x-auto rounded-xl p-3 text-[11px] leading-relaxed">
              {`// Movement command\n${formatPacketExample({ type: 'movement', command: 'forward', speed: 50, gait: 'trot', seq: 1 })}\n\n// Single servo command\n${formatPacketExample({ type: 'servo', joint: 'front_left_hip', angle: 90, seq: 2 })}`}
            </pre>
          </GlassCard>
        </div>
      </div>

      {/* Team-Only 2FA Security & Audit Console */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <GlassCard className="space-y-4 xl:col-span-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
                Restricted Operator Session
              </p>
              <h2 className="font-display mt-0.5 flex items-center gap-2 text-base font-semibold">
                <ShieldCheck className="h-4 w-4 text-[var(--status-ok)]" />
                {teamMember?.username ?? 'Verified Operator'}
              </h2>
              <p className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                {teamMember?.email} · Expires in {formatUptime(remainingMs)}
              </p>
            </div>
            <MetallicButton variant="glass" onClick={handleLockAndHide}>
              <Lock className="h-3.5 w-3.5" />
              Lock &amp; Hide
            </MetallicButton>
          </div>

          <div className="glass-subtle rounded-xl p-3 text-xs text-[var(--text-secondary)]">
            Backup recovery codes remaining:{' '}
            <span className="font-mono-tech font-semibold text-[var(--text-primary)]">
              {rotatedCodes ? rotatedCodes.length : teamRemainingRecoveryCodes}
            </span>
          </div>

          <form onSubmit={handleRotateCodes} className="space-y-2.5 border-t border-[var(--glass-border)] pt-3">
            <p className="text-[11px] text-[var(--text-secondary)]">
              Rotate 8 single-use recovery codes (confirm with live 6-digit TOTP code):
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={rotateCode}
                onChange={(e) => setRotateCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="robotics-input font-mono-tech w-32 rounded-xl px-3 py-2 text-center text-sm tracking-[0.25em] outline-none"
              />
              <MetallicButton type="submit" variant="glass" className="flex-1">
                Rotate Codes
              </MetallicButton>
            </div>
          </form>

          {rotatedCodes && (
            <div className="rounded-xl border border-[var(--status-ok)]/35 bg-[var(--status-ok-bg)] p-3 text-xs">
              <p className="font-semibold text-[var(--status-ok)]">New recovery codes (save once):</p>
              <pre className="font-mono-tech mt-1.5 grid grid-cols-2 gap-1 text-[11px] text-[var(--text-primary)]">
                {rotatedCodes.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </pre>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile('kinetic8-recovery-codes.txt', `${rotatedCodes.join('\n')}\n`, 'text/plain')
                }
                className="mt-2 font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--accent-amber)] underline cursor-pointer"
              >
                Download .txt
              </button>
            </div>
          )}
        </GlassCard>

        <GlassCard className="xl:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold">Security Audit Log</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Server-recorded 2FA logins, lockouts, replay blocks, and revocations.
              </p>
            </div>
            <button
              type="button"
              onClick={loadAudit}
              className="glass-subtle rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Refresh security audit log"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          {auditError ? (
            <p className="py-6 text-center text-xs text-[var(--status-danger)]">{auditError}</p>
          ) : auditLogs.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">No audit events yet.</p>
          ) : (
            <div className="max-h-64 divide-y divide-[var(--glass-border)] overflow-y-auto pr-1 text-xs">
              {auditLogs.map((row) => (
                <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <span className="font-mono-tech mr-2 rounded bg-[var(--accent-amber-soft)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--accent-amber)]">
                      {row.event_type}
                    </span>
                    <span className="text-[var(--text-primary)]">{row.detail}</span>
                  </div>
                  <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                    {new Date(row.created_at).toLocaleTimeString([], { hour12: false })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>

      {/* OWNER-ONLY TEAM MEMBER MANAGEMENT (Hidden from regular team_member accounts) */}
      {isOwner && (
        <GlassCard className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono-tech flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
                <Crown className="h-3.5 w-3.5" />
                Owner-Only Access Control
              </p>
              <h2 className="font-display mt-0.5 text-lg font-semibold">Team Members</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Public self-enrollment is permanently closed. Only your primary operator account can
                add, unlock, or revoke teammates (verified with your team code).
              </p>
            </div>
            <ModeBadge tone="ok" label={`${members.length} Authorized`} />
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Add Member Form */}
            <form onSubmit={handleAddMember} className="space-y-3 xl:col-span-5">
              <p className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Add Authorized Member
              </p>
              <input
                type="text"
                required
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="Member name"
                className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
              />
              <input
                type="email"
                required
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                placeholder="Member email"
                className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
              />
              <input
                type="password"
                required
                minLength={10}
                value={memberPassword}
                onChange={(e) => setMemberPassword(e.target.value)}
                placeholder="Initial strong password (10+ chars, Aa1)"
                className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
              />
              <input
                type="password"
                required
                value={memberTeamCode}
                onChange={(e) => setMemberTeamCode(e.target.value)}
                placeholder="Confirm private team code"
                className="robotics-input font-mono-tech w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
              />
              <MetallicButton type="submit" disabled={addingMember} className="w-full">
                <UserPlus className="h-4 w-4" />
                {addingMember ? 'Provisioning 2FA…' : 'Add Member & Generate 2FA'}
              </MetallicButton>
            </form>

            {/* Authorized Member Roster + Newly Created QR Hand-off */}
            <div className="space-y-4 xl:col-span-7">
              {newMemberBundle && (
                <div className="rounded-2xl border border-[var(--status-ok)]/40 bg-[var(--status-ok-bg)] p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="shrink-0 overflow-hidden rounded-xl bg-white p-1.5">
                      <img
                        src={newMemberBundle.qrDataUrl}
                        alt={`2FA QR for ${newMemberBundle.email}`}
                        className="h-32 w-32"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                      <p className="font-semibold text-[var(--status-ok)]">
                        Share privately with {newMemberBundle.email} (shown once)
                      </p>
                      <code className="robotics-code font-mono-tech block truncate rounded-lg px-2 py-1 text-[10px]">
                        Secret: {newMemberBundle.manualSecret}
                      </code>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            downloadTextFile(
                              `kinetic8-2fa-${newMemberBundle.email.replace(/[^a-z0-9]/gi, '_')}.txt`,
                              `KINETIC-8 Member 2FA Hand-off\nEmail: ${newMemberBundle.email}\nAuthenticator Key: ${newMemberBundle.manualSecret}\n\nRecovery Codes:\n${newMemberBundle.recoveryCodes.join('\n')}\n`,
                              'text/plain',
                            )
                          }
                          className="glass-subtle rounded-lg px-3 py-1.5 text-[11px] font-medium cursor-pointer"
                        >
                          Download Recovery Codes
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewMemberBundle(null)}
                          className="px-2 py-1.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="divide-y divide-[var(--glass-border)] rounded-2xl border border-[var(--glass-border)]">
                {members.map((m) => (
                  <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">{m.username}</span>
                        <ModeBadge
                          tone={m.role === 'admin_operator' ? 'sim' : 'neutral'}
                          label={m.role === 'admin_operator' ? 'Owner' : 'Member'}
                        />
                        {m.locked && <ModeBadge tone="danger" label="Locked" />}
                      </div>
                      <p className="font-mono-tech mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {m.email}
                      </p>
                    </div>
                    {m.role !== 'admin_operator' && (
                      <div className="flex items-center gap-2">
                        {m.locked && (
                          <button
                            type="button"
                            onClick={() => handleUnlockMember(m)}
                            className="glass-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-[var(--accent-amber)] cursor-pointer"
                          >
                            <Unlock className="h-3 w-3" />
                            Unlock
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m)}
                          className="glass-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-[var(--status-danger)] hover:border-[var(--status-danger)]/40 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Active 2FA Hardware Sessions + Panic Revoke All */}
              <div className="space-y-2.5 border-t border-[var(--glass-border)] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    Active Hardware Sessions ({activeSessions.length})
                  </p>
                  <button
                    type="button"
                    onClick={handlePanicRevokeAll}
                    className="rounded-lg border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--status-danger)] hover:brightness-110 cursor-pointer"
                  >
                    Revoke All Sessions
                  </button>
                </div>
                <div className="divide-y divide-[var(--glass-border)] rounded-xl border border-[var(--glass-border)]">
                  {activeSessions.map((s) => (
                    <div key={s.jti} className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]">
                      <div className="min-w-0">
                        <span className="font-semibold text-[var(--text-primary)]">{s.username}</span>{' '}
                        {s.current && (
                          <span className="font-mono-tech text-[9px] text-[var(--status-ok)]">
                            (this device)
                          </span>
                        )}
                        <p className="font-mono-tech truncate text-[10px] text-[var(--text-muted)]">
                          Last seen {new Date(s.last_seen_at).toLocaleTimeString([], { hour12: false })}
                        </p>
                      </div>
                      {!s.current && (
                        <button
                          type="button"
                          onClick={() => handleRevokeSession(s.jti)}
                          className="glass-subtle rounded-lg px-2 py-1 text-[10px] text-[var(--status-danger)] cursor-pointer"
                        >
                          Kick
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </GlassCard>
      )}
    </div>
  );
};

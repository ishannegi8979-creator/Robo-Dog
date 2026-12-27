import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Download,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
} from 'lucide-react';
import { useRobotStore } from '@/store/useRobotStore';
import {
  fetchTeamStatus,
  ownerSetupConfirm,
  ownerSetupStart,
  teamLoginStep1,
  teamLoginStep2,
} from '@/lib/api';
import { downloadTextFile } from '@/lib/utils';
import { Modal } from '@/components/ui/Modal';
import { MetallicButton } from '@/components/effects/MotionPrimitives';
import { cn } from '@/lib/utils';

export const TeamAccessModal: React.FC = () => {
  const open = useRobotStore((s) => s.teamModalOpen);
  const setOpen = useRobotStore((s) => s.setTeamModalOpen);
  const unlockTeamHardware = useRobotStore((s) => s.unlockTeamHardware);
  const pushToast = useRobotStore((s) => s.pushToast);

  const [ownerClaimed, setOwnerClaimed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<'login' | 'claim'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Login Step 1 & Step 2
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [hintEmail, setHintEmail] = useState('');
  const [challengeExpAt, setChallengeExpAt] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [useRecovery, setUseRecovery] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');

  // One-Time Primary Owner Claim (disappears forever once claimed!)
  const [claimStage, setClaimStage] = useState<'form' | 'verify'>('form');
  const [teamCode, setTeamCode] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [enrollToken, setEnrollToken] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [manualSecret, setManualSecret] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [confirmCode, setConfirmCode] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  const resetAll = () => {
    setError(null);
    setBusy(false);
    setStep(1);
    setPassword('');
    setChallengeToken('');
    setTotpCode('');
    setRecoveryCode('');
    setUseRecovery(false);
    setClaimStage('form');
    setTeamCode('');
    setOwnerPassword('');
    setEnrollToken('');
    setQrDataUrl('');
    setManualSecret('');
    setRecoveryCodes([]);
    setConfirmCode('');
    setCopiedSecret(false);
  };

  useEffect(() => {
    if (!open) {
      resetAll();
      return;
    }
    fetchTeamStatus()
      .then((status) => {
        setOwnerClaimed(status.ownerClaimed);
        setTab(status.ownerClaimed ? 'login' : 'claim');
      })
      .catch(() => {
        setOwnerClaimed(true);
        setTab('login');
        setError('API server offline. Start with "npm run dev:full" on http://localhost:5173.');
      });
  }, [open]);

  useEffect(() => {
    if (step !== 2 || !challengeExpAt) return;
    const tick = () => {
      const left = Math.max(0, Math.round((challengeExpAt - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) {
        setError('Verification challenge expired. Sign in again.');
        setStep(1);
        setChallengeToken('');
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [step, challengeExpAt]);

  const handleStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await teamLoginStep1({ email, password });
      setChallengeToken(res.challengeToken);
      setHintEmail(res.hintEmail);
      setChallengeExpAt(Date.now() + res.challengeExpiresInSec * 1000);
      setPassword('');
      setStep(2);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await teamLoginStep2({
        challengeToken,
        totpCode: useRecovery ? undefined : totpCode.replace(/\s+/g, ''),
        recoveryCode: useRecovery ? recoveryCode.trim() : undefined,
      });
      unlockTeamHardware({
        member: res.member,
        expiresAt: res.expiresAt,
        remainingRecoveryCodes: res.remainingRecoveryCodes,
      });
      resetAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await ownerSetupStart({
        teamCode: teamCode.trim(),
        username: ownerName.trim(),
        email: ownerEmail.trim(),
        password: ownerPassword,
      });
      setEnrollToken(res.enrollToken);
      setQrDataUrl(res.qrDataUrl);
      setManualSecret(res.manualSecret);
      setRecoveryCodes(res.recoveryCodes);
      setOwnerPassword('');
      setTeamCode('');
      setClaimStage('verify');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await ownerSetupConfirm({
        enrollToken,
        totpCode: confirmCode.replace(/\s+/g, ''),
      });
      pushToast('Owner Account Claimed', res.message, 'success');
      setOwnerClaimed(true);
      setTab('login');
      setEmail(ownerEmail);
      setClaimStage('form');
      setConfirmCode('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title="Restricted Operator Verification"
      subtitle="Team-only hardware access. Only the primary operator can add team members after 2FA sign-in."
      maxWidth="max-w-lg"
    >
      {/* Only show Claim Owner tab before the first owner activates 2FA — permanently hidden after! */}
      {ownerClaimed === false && (
        <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--glass-border)] p-1">
          <button
            type="button"
            onClick={() => {
              setTab('claim');
              setError(null);
            }}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer',
              tab === 'claim'
                ? 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
            )}
          >
            <Crown className="h-3.5 w-3.5" />
            Claim Owner
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError(null);
            }}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer',
              tab === 'login'
                ? 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
            )}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            2-Step Sign In
          </button>
        </div>
      )}

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] p-3 text-xs text-[var(--status-danger)]">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {tab === 'login' ? (
        step === 1 ? (
          <form onSubmit={handleStep1} className="space-y-3.5">
            <div className="flex items-center gap-2 text-[11px] font-medium text-[var(--text-secondary)]">
              <span className="font-mono-tech inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent-amber)] text-[10px] font-bold text-[#111]">
                1
              </span>
              Step 1 of 2 — Operator / Added Member Credentials
            </div>

            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Authorized email"
              className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
            />
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
            />
            <MetallicButton type="submit" disabled={busy} className="w-full">
              <Lock className="h-4 w-4" />
              {busy ? 'Verifying…' : 'Continue to Step 2'}
            </MetallicButton>
          </form>
        ) : (
          <form onSubmit={handleStep2} className="space-y-3.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-2 font-medium text-[var(--text-secondary)]">
                <span className="font-mono-tech inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent-amber)] text-[10px] font-bold text-[#111]">
                  2
                </span>
                Step 2 of 2 — Verify {hintEmail}
              </span>
              <span className="font-mono-tech text-[var(--accent-amber)]">
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
              </span>
            </div>

            {!useRecovery ? (
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <Smartphone className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                  6-digit code from Authenticator app
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="robotics-input font-mono-tech w-full rounded-xl px-4 py-3 text-center text-2xl tracking-[0.42em] outline-none"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <KeyRound className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                  Single-use backup recovery code
                </label>
                <input
                  type="text"
                  required
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                  placeholder="XXXX-XXXX"
                  className="robotics-input font-mono-tech w-full rounded-xl px-4 py-3 text-center text-lg tracking-[0.22em] outline-none"
                />
              </div>
            )}

            <MetallicButton type="submit" disabled={busy} className="w-full">
              <ShieldCheck className="h-4 w-4" />
              {busy ? 'Checking code…' : 'Unlock Hardware Mode'}
            </MetallicButton>

            <div className="flex items-center justify-between text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setChallengeToken('');
                  setError(null);
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                ← Back to Step 1
              </button>
              <button
                type="button"
                onClick={() => {
                  setUseRecovery((v) => !v);
                  setError(null);
                }}
                className="text-[var(--accent-champagne)] hover:underline cursor-pointer"
              >
                {useRecovery ? 'Use 6-digit authenticator' : 'Use backup recovery code'}
              </button>
            </div>
          </form>
        )
      ) : claimStage === 'form' ? (
        <form onSubmit={handleOwnerStart} className="space-y-3">
          <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
            One-time setup for the primary operator. Once activated with 2FA, this setup closes
            permanently and only your account can add team members.
          </p>
          <input
            type="password"
            required
            value={teamCode}
            onChange={(e) => setTeamCode(e.target.value)}
            placeholder="Private team code"
            className="robotics-input font-mono-tech w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
          />
          <input
            type="text"
            required
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
            placeholder="Your operator name"
            className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
          />
          <input
            type="email"
            required
            value={ownerEmail}
            onChange={(e) => setOwnerEmail(e.target.value)}
            placeholder="Your email"
            className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
          />
          <input
            type="password"
            required
            minLength={10}
            value={ownerPassword}
            onChange={(e) => setOwnerPassword(e.target.value)}
            placeholder="Strong password (10+ chars, upper/lower/digit)"
            className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
          />
          <MetallicButton type="submit" disabled={busy} className="w-full">
            <Crown className="h-4 w-4" />
            {busy ? 'Generating 2FA key…' : 'Set Up Owner Authenticator'}
          </MetallicButton>
        </form>
      ) : (
        <form onSubmit={handleOwnerConfirm} className="space-y-4">
          <div className="flex flex-col items-center gap-3 sm:flex-row">
            {qrDataUrl && (
              <div className="shrink-0 overflow-hidden rounded-xl border border-[var(--glass-border)] bg-white p-1.5">
                <img src={qrDataUrl} alt="Authenticator 2FA setup QR code" className="h-36 w-36" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-2 text-xs">
              <p className="font-semibold text-[var(--text-primary)]">
                Scan with Google Authenticator, Authy, or 1Password
              </p>
              <div className="flex items-center gap-1.5">
                <code className="robotics-code font-mono-tech flex-1 truncate rounded-lg px-2 py-1.5 text-[10px]">
                  {manualSecret}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(manualSecret);
                    setCopiedSecret(true);
                    setTimeout(() => setCopiedSecret(false), 1800);
                  }}
                  className="glass-subtle rounded-lg p-1.5 cursor-pointer"
                  aria-label="Copy secret key"
                >
                  {copiedSecret ? (
                    <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    'kinetic8-owner-recovery-codes.txt',
                    `KINETIC-8 Primary Operator 2FA Recovery Codes\nAccount: ${ownerEmail}\n\n${recoveryCodes.join('\n')}\n`,
                    'text/plain',
                  )
                }
                className="glass-subtle flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium cursor-pointer"
              >
                <Download className="h-3 w-3" />
                Save {recoveryCodes.length} Recovery Codes
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              Enter live 6-digit code to lock ownership &amp; close setup
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={confirmCode}
              onChange={(e) => setConfirmCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="robotics-input font-mono-tech w-full rounded-xl px-4 py-2.5 text-center text-xl tracking-[0.38em] outline-none"
            />
          </div>

          <MetallicButton type="submit" disabled={busy} className="w-full">
            {busy ? 'Confirming…' : 'Activate Owner 2FA'}
          </MetallicButton>
        </form>
      )}
    </Modal>
  );
};

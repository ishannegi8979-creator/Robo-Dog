import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  LogOut,
  RefreshCw,
  Star,
  TriangleAlert,
  UserCheck,
} from 'lucide-react';
import type { AuthUser, ReviewItem, ReviewSummary } from '@/types/robot';
import {
  checkBackendHealth,
  fetchCurrentUser,
  fetchReviews,
  getActiveBackendKind,
  loginAccount,
  logoutAccount,
  registerAccount,
  submitReview,
} from '@/lib/api';
import { useRobotStore } from '@/store/useRobotStore';
import { GlassCard, ModeBadge, SectionHeader } from '@/components/ui/GlassCard';
import { MetallicButton } from '@/components/effects/MotionPrimitives';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/utils';

const EMPTY_SUMMARY: ReviewSummary = {
  total: 0,
  average: 0,
  distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
};

export const ReviewsPage: React.FC = () => {
  const pushToast = useRobotStore((s) => s.pushToast);

  const [sort, setSort] = useState<'newest' | 'highest' | 'lowest'>('newest');
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [summary, setSummary] = useState<ReviewSummary>(EMPTY_SUMMARY);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [backendDetail, setBackendDetail] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Review form
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [username, setUsername] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');

  // Optional Account Auth (Express backend)
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authUsername, setAuthUsername] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const backendKind = getActiveBackendKind();

  const load = useCallback(async () => {
    setLoading(true);
    const health = await checkBackendHealth();
    setBackendOnline(health.online);
    setBackendDetail(health.detail ?? '');
    if (!health.online) {
      setLoading(false);
      return;
    }
    try {
      const data = await fetchReviews(sort);
      setReviews(data.reviews);
      setSummary(data.summary);
    } catch (err) {
      setBackendOnline(false);
      setBackendDetail((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [sort]);

  useEffect(() => {
    load();
    fetchCurrentUser().then((u) => {
      if (u) {
        setUser(u);
        setUsername((prev) => prev || u.username);
      }
    });
  }, [load]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backendOnline) {
      pushToast(
        'Backend offline',
        'Public reviews require a running Express/SQLite or Supabase backend.',
        'error',
      );
      return;
    }
    if (username.trim().length < 2 || title.trim().length < 3 || message.trim().length < 10) {
      pushToast(
        'Incomplete review',
        'Enter a username (2+ chars), title (3+ chars), and feedback message (10+ chars).',
        'warning',
      );
      return;
    }
    setSubmitting(true);
    try {
      await submitReview({ username, rating, title, message });
      setTitle('');
      setMessage('');
      pushToast('Review published', 'Saved persistently to the public review database.', 'success');
      await load();
    } catch (err) {
      pushToast('Submission failed', (err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      const res =
        authMode === 'register'
          ? await registerAccount({ username: authUsername, email: authEmail, password: authPassword })
          : await loginAccount({ email: authEmail, password: authPassword });
      setUser(res.user);
      setUsername(res.user.username);
      setAuthModalOpen(false);
      setAuthPassword('');
      pushToast(
        authMode === 'register' ? 'Account created' : 'Signed in',
        `Welcome, ${res.user.username}.`,
        'success',
      );
    } catch (err) {
      pushToast('Authentication error', (err as Error).message, 'error');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <SectionHeader
        eyebrow="Community & Field Feedback"
        title="Reviews & Feedback"
        description="Public reviews are persisted exclusively on a real backend database (Express + SQLite locally, or Supabase in production). Local browser storage is never disguised as public reviews."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ModeBadge
              tone={backendOnline ? 'ok' : 'warn'}
              icon={<Database className="h-3 w-3" />}
              label={
                backendOnline === null
                  ? 'Checking DB…'
                  : backendOnline
                    ? `${backendKind} Connected`
                    : 'Backend Offline'
              }
            />
            {backendKind === 'express-sqlite' &&
              (user ? (
                <MetallicButton
                  variant="glass"
                  onClick={() => {
                    logoutAccount();
                    setUser(null);
                    pushToast('Signed out', 'Operator session cleared.', 'info');
                  }}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {user.username}
                </MetallicButton>
              ) : (
                <MetallicButton
                  variant="glass"
                  disabled={!backendOnline}
                  onClick={() => setAuthModalOpen(true)}
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  Sign In
                </MetallicButton>
              ))}
          </div>
        }
      />

      {backendOnline === false && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[var(--status-warn)]/40 bg-[var(--status-warn-bg)] p-4 text-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warn)]" />
            <div>
              <p className="font-semibold text-[var(--status-warn)]">
                Public Review Backend Unreachable
              </p>
              <p className="mt-0.5 text-[var(--text-secondary)]">
                {backendDetail || 'Start the Node/Express API with "npm run dev:full" (or configure Supabase .env keys).'}
              </p>
            </div>
          </div>
          <MetallicButton variant="glass" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </MetallicButton>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Rating Summary + Submit Form */}
        <div className="space-y-5 xl:col-span-5">
          <GlassCard>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                  Rating Summary
                </p>
                <p className="font-display mt-1 text-4xl font-bold">
                  {summary.total > 0 ? summary.average.toFixed(1) : '—'}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {summary.total} {summary.total === 1 ? 'verified review' : 'reviews'}
                </p>
              </div>
              <div className="flex-1 space-y-1.5">
                {([5, 4, 3, 2, 1] as const).map((star) => {
                  const count = summary.distribution[star] ?? 0;
                  const pct = summary.total > 0 ? (count / summary.total) * 100 : 0;
                  return (
                    <div key={star} className="flex items-center gap-2 text-[11px]">
                      <span className="font-mono-tech w-4 text-[var(--text-muted)]">{star}</span>
                      <Star className="h-3 w-3 fill-[var(--accent-amber)] text-[var(--accent-amber)]" />
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                        <div
                          className="metallic-fill h-full rounded-full transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="font-mono-tech w-6 text-right text-[var(--text-muted)]">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </GlassCard>

          <GlassCard>
            <h2 className="font-display mb-4 text-base font-semibold">Submit Public Feedback</h2>
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <span className="font-mono-tech mb-1.5 block text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Rating
                </span>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onMouseEnter={() => setHoverRating(n)}
                      onMouseLeave={() => setHoverRating(0)}
                      onClick={() => setRating(n)}
                      aria-label={`${n} star rating`}
                      className="p-1 transition hover:scale-110 cursor-pointer"
                    >
                      <Star
                        className={cn(
                          'h-6 w-6 transition-colors',
                          (hoverRating || rating) >= n
                            ? 'fill-[var(--accent-amber)] text-[var(--accent-amber)]'
                            : 'text-[var(--text-muted)]',
                        )}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Your name / handle"
                maxLength={48}
                className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
              />
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Review headline"
                maxLength={90}
                className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
              />
              <textarea
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Share notes on gait stability, latency, servo tuning, or UI clarity…"
                maxLength={800}
                className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
              />
              <MetallicButton
                type="submit"
                disabled={!backendOnline || submitting}
                className="w-full"
              >
                {submitting ? 'Publishing…' : 'Publish Review'}
              </MetallicButton>
            </form>
          </GlassCard>
        </div>

        {/* Review Feed */}
        <div className="space-y-4 xl:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Published Reviews</h2>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as 'newest' | 'highest' | 'lowest')}
              className="glass-subtle rounded-xl px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none cursor-pointer"
            >
              <option value="newest">Sort: Newest</option>
              <option value="highest">Sort: Highest Rating</option>
              <option value="lowest">Sort: Lowest Rating</option>
            </select>
          </div>

          {loading ? (
            <GlassCard className="py-12 text-center text-xs text-[var(--text-muted)]">
              Loading public reviews from database…
            </GlassCard>
          ) : !backendOnline ? (
            <GlassCard className="py-12 text-center text-xs text-[var(--text-muted)]">
              Connect to the Express API server or configure Supabase to view and post public reviews.
            </GlassCard>
          ) : reviews.length === 0 ? (
            <GlassCard className="py-12 text-center text-xs text-[var(--text-muted)]">
              No public reviews published yet. Be the first to leave feedback.
            </GlassCard>
          ) : (
            <div className="space-y-3">
              {reviews.map((r) => (
                <GlassCard key={r.id} padding="md">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={cn(
                              'h-3.5 w-3.5',
                              i < r.rating
                                ? 'fill-[var(--accent-amber)] text-[var(--accent-amber)]'
                                : 'text-[var(--text-muted)]/40',
                            )}
                          />
                        ))}
                      </div>
                      <h3 className="font-display mt-1.5 text-base font-semibold text-[var(--text-primary)]">
                        {r.title}
                      </h3>
                    </div>
                    <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                      {new Date(r.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {r.message}
                  </p>
                  <div className="mt-3 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                    <span className="font-medium text-[var(--text-primary)]">{r.username}</span>
                    {r.verified_user && (
                      <span className="inline-flex items-center gap-1 text-[var(--status-ok)]">
                        <CheckCircle2 className="h-3 w-3" />
                        Verified account
                      </span>
                    )}
                    <span className="ml-auto font-mono-tech text-[9px] uppercase">
                      {r.source_backend}
                    </span>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Sign In / Register Modal */}
      <Modal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        title={authMode === 'login' ? 'Operator Sign In' : 'Create Operator Account'}
        subtitle="Uses scrypt password hashing and HMAC-signed session tokens on the Express backend."
      >
        <form onSubmit={handleAuth} className="space-y-3">
          {authMode === 'register' && (
            <input
              type="text"
              required
              value={authUsername}
              onChange={(e) => setAuthUsername(e.target.value)}
              placeholder="Username"
              className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
            />
          )}
          <input
            type="email"
            required
            value={authEmail}
            onChange={(e) => setAuthEmail(e.target.value)}
            placeholder="Email address"
            className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
          />
          <input
            type="password"
            required
            minLength={6}
            value={authPassword}
            onChange={(e) => setAuthPassword(e.target.value)}
            placeholder="Password (min 6 characters)"
            className="robotics-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
          />
          <MetallicButton type="submit" disabled={authBusy} className="w-full">
            {authBusy ? 'Working…' : authMode === 'login' ? 'Sign In' : 'Create Account'}
          </MetallicButton>
          <button
            type="button"
            onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
            className="w-full pt-1 text-center text-xs text-[var(--accent-champagne)] hover:underline cursor-pointer"
          >
            {authMode === 'login'
              ? 'Need an account? Register instead'
              : 'Already have an account? Sign in'}
          </button>
        </form>
      </Modal>
    </div>
  );
};

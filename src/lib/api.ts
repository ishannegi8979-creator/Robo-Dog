import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthUser, ReviewItem, ReviewSummary } from '@/types/robot';

const TOKEN_STORAGE_KEY = 'kinetic8_auth_token_v1';
const API_BASE_KEY = 'kinetic8_api_base_v1';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let supabaseInstance: SupabaseClient | null = null;
function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured || !SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  if (!supabaseInstance) {
    supabaseInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return supabaseInstance;
}

export function getApiBaseUrl(): string {
  try {
    const custom = localStorage.getItem(API_BASE_KEY);
    if (custom !== null) return custom.replace(/\/+$/, '');
  } catch {
    // ignore
  }
  return ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/+$/, '');
}

export function setApiBaseUrl(url: string): void {
  try {
    localStorage.setItem(API_BASE_KEY, url.trim().replace(/\/+$/, ''));
  } catch {
    // ignore
  }
}

export function getStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export type BackendKind = 'supabase' | 'express-sqlite';

export function getActiveBackendKind(): BackendKind {
  return isSupabaseConfigured ? 'supabase' : 'express-sqlite';
}

export function computeSummary(reviews: ReviewItem[]): ReviewSummary {
  const dist: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  if (reviews.length === 0) {
    return { total: 0, average: 0, distribution: dist };
  }
  let sum = 0;
  for (const r of reviews) {
    const bucket = Math.min(5, Math.max(1, Math.round(r.rating))) as 1 | 2 | 3 | 4 | 5;
    dist[bucket] += 1;
    sum += r.rating;
  }
  return {
    total: reviews.length,
    average: Math.round((sum / reviews.length) * 10) / 10,
    distribution: dist,
  };
}

export async function checkBackendHealth(): Promise<{ online: boolean; backend: BackendKind; detail?: string }> {
  const sb = getSupabase();
  if (sb) {
    try {
      const { error } = await sb.from('reviews').select('id', { count: 'exact', head: true });
      if (error) return { online: false, backend: 'supabase', detail: error.message };
      return { online: true, backend: 'supabase' };
    } catch (err) {
      return { online: false, backend: 'supabase', detail: (err as Error).message };
    }
  }

  try {
    const res = await fetch(`${getApiBaseUrl()}/api/health`, { method: 'GET' });
    if (!res.ok) return { online: false, backend: 'express-sqlite', detail: `HTTP ${res.status}` };
    return { online: true, backend: 'express-sqlite' };
  } catch {
    return {
      online: false,
      backend: 'express-sqlite',
      detail: 'Start the API server with "npm run dev:server" or "npm run dev:full".',
    };
  }
}

export async function fetchReviews(sort: 'newest' | 'highest' | 'lowest' = 'newest'): Promise<{
  reviews: ReviewItem[];
  summary: ReviewSummary;
  backend: BackendKind;
}> {
  const sb = getSupabase();
  if (sb) {
    const col = sort === 'newest' ? 'created_at' : 'rating';
    const ascending = sort === 'lowest';
    const { data, error } = await sb
      .from('reviews')
      .select('id, username, rating, title, message, created_at, verified_user')
      .order(col, { ascending });
    if (error) throw new Error(error.message);
    const items: ReviewItem[] = (data ?? []).map((row) => ({
      ...row,
      source_backend: 'supabase',
    }));
    return { reviews: items, summary: computeSummary(items), backend: 'supabase' };
  }

  const res = await fetch(`${getApiBaseUrl()}/api/reviews?sort=${encodeURIComponent(sort)}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Review service returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as { reviews: ReviewItem[]; summary: ReviewSummary };
  return {
    reviews: data.reviews.map((r) => ({ ...r, source_backend: 'express-sqlite' })),
    summary: data.summary,
    backend: 'express-sqlite',
  };
}

export async function submitReview(input: {
  username: string;
  rating: number;
  title: string;
  message: string;
}): Promise<ReviewItem> {
  const sb = getSupabase();
  if (sb) {
    const { data: sessionData } = await sb.auth.getSession();
    const { data, error } = await sb
      .from('reviews')
      .insert({
        username: input.username.trim(),
        rating: input.rating,
        title: input.title.trim(),
        message: input.message.trim(),
        verified_user: Boolean(sessionData.session?.user),
        user_id: sessionData.session?.user.id ?? null,
      })
      .select('id, username, rating, title, message, created_at, verified_user')
      .single();
    if (error) throw new Error(error.message);
    return { ...data, source_backend: 'supabase' };
  }

  const token = getStoredToken();
  const res = await fetch(`${getApiBaseUrl()}/api/reviews`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; review?: ReviewItem };
  if (!res.ok || !body.review) {
    throw new Error(body.error ?? `Failed to submit review (HTTP ${res.status})`);
  }
  return { ...body.review, source_backend: 'express-sqlite' };
}

export async function registerAccount(input: {
  username: string;
  email: string;
  password: string;
}): Promise<{ user: AuthUser; token: string }> {
  const res = await fetch(`${getApiBaseUrl()}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    user?: AuthUser;
    token?: string;
  };
  if (!res.ok || !body.user || !body.token) {
    throw new Error(body.error ?? 'Registration failed.');
  }
  setStoredToken(body.token);
  return { user: body.user, token: body.token };
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser; token: string }> {
  const res = await fetch(`${getApiBaseUrl()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    user?: AuthUser;
    token?: string;
  };
  if (!res.ok || !body.user || !body.token) {
    throw new Error(body.error ?? 'Sign-in failed.');
  }
  setStoredToken(body.token);
  return { user: body.user, token: body.token };
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  const token = getStoredToken();
  if (!token) return null;
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      setStoredToken(null);
      return null;
    }
    const body = (await res.json()) as { user: AuthUser };
    return body.user ?? null;
  } catch {
    return null;
  }
}

export function logoutAccount(): void {
  setStoredToken(null);
}

// ============================================================================
// Hidden Team Hardware Mode 2-Step Verification API (TOTP RFC 6238)
// ============================================================================

const TEAM_HW_TOKEN_KEY = 'kinetic8_team_hw_token_v1';

export interface TeamMemberInfo {
  id: string;
  username: string;
  email: string;
  role: string;
}

export interface TeamSessionInfo {
  jti: string;
  expiresAt: number;
  member: TeamMemberInfo;
  remainingRecoveryCodes: number;
}

export interface AuditLogRow {
  id: string;
  event_type: string;
  actor_email: string | null;
  detail: string;
  created_at: string;
}

export function getTeamHwToken(): string | null {
  try {
    return sessionStorage.getItem(TEAM_HW_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setTeamHwToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(TEAM_HW_TOKEN_KEY, token);
    else sessionStorage.removeItem(TEAM_HW_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export async function teamLoginStep1(input: {
  email: string;
  password: string;
}): Promise<{
  requiresTwoFactor: boolean;
  challengeToken: string;
  challengeExpiresInSec: number;
  hintEmail: string;
}> {
  const res = await fetch(`${getApiBaseUrl()}/api/team/login/step1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Step 1 verification failed (HTTP ${res.status})`);
  return body;
}

export async function teamLoginStep2(input: {
  challengeToken: string;
  totpCode?: string;
  recoveryCode?: string;
}): Promise<{
  hwToken: string;
  expiresAt: number;
  verifiedMethod: 'totp' | 'recovery_code';
  remainingRecoveryCodes: number;
  member: TeamMemberInfo;
}> {
  const res = await fetch(`${getApiBaseUrl()}/api/team/login/step2`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Step 2 verification failed (HTTP ${res.status})`);
  setTeamHwToken(body.hwToken);
  return body;
}

export async function fetchTeamStatus(): Promise<{
  ownerClaimed: boolean;
}> {
  const res = await fetch(`${getApiBaseUrl()}/api/team/status`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Backend API unreachable.');
  return body;
}

export async function ownerSetupStart(input: {
  teamCode: string;
  username: string;
  email: string;
  password: string;
}): Promise<{
  enrollToken: string;
  manualSecret: string;
  qrDataUrl: string;
  recoveryCodes: string[];
}> {
  const res = await fetch(`${getApiBaseUrl()}/api/team/owner/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Owner setup failed (HTTP ${res.status})`);
  return body;
}

export async function ownerSetupConfirm(input: {
  enrollToken: string;
  totpCode: string;
}): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`${getApiBaseUrl()}/api/team/owner/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `2FA confirmation failed (HTTP ${res.status})`);
  return body;
}

export interface ManagedTeamMember {
  id: string;
  username: string;
  email: string;
  role: string;
  totp_enabled: boolean;
  failed_attempts: number;
  locked: boolean;
  created_at: string;
}

export async function fetchTeamMembers(): Promise<ManagedTeamMember[]> {
  const token = getTeamHwToken();
  if (!token) throw new Error('Operator session required.');
  const res = await fetch(`${getApiBaseUrl()}/api/team/members`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Failed to load team roster.');
  return body.members ?? [];
}

export async function addTeamMember(input: {
  teamCode: string;
  username: string;
  email: string;
  password: string;
}): Promise<{
  member: ManagedTeamMember;
  manualSecret: string;
  qrDataUrl: string;
  recoveryCodes: string[];
}> {
  const token = getTeamHwToken();
  if (!token) throw new Error('Operator session required.');
  const res = await fetch(`${getApiBaseUrl()}/api/team/members`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Failed to add member (HTTP ${res.status})`);
  return body;
}

export async function removeTeamMember(memberId: string): Promise<void> {
  const token = getTeamHwToken();
  if (!token) throw new Error('Operator session required.');
  const res = await fetch(`${getApiBaseUrl()}/api/team/members/${encodeURIComponent(memberId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Failed to remove member.');
}

export async function unlockTeamMember(memberId: string): Promise<void> {
  const token = getTeamHwToken();
  if (!token) throw new Error('Operator session required.');
  const res = await fetch(
    `${getApiBaseUrl()}/api/team/members/${encodeURIComponent(memberId)}/unlock`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Failed to unlock account.');
}

export interface ActiveTeamSessionRow {
  jti: string;
  username: string;
  email: string;
  role: string;
  created_at: string;
  last_seen_at: string;
  expires_at: number;
  current: boolean;
}

export async function fetchActiveTeamSessions(): Promise<ActiveTeamSessionRow[]> {
  const token = getTeamHwToken();
  if (!token) throw new Error('Operator session required.');
  const res = await fetch(`${getApiBaseUrl()}/api/team/sessions`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Failed to load sessions.');
  return body.sessions ?? [];
}

export async function revokeTeamSession(jti: string): Promise<void> {
  const token = getTeamHwToken();
  if (!token) throw new Error('Operator session required.');
  const res = await fetch(`${getApiBaseUrl()}/api/team/sessions/${encodeURIComponent(jti)}/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: '{}',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Failed to revoke session.');
}

export async function revokeAllTeamSessions(): Promise<void> {
  const token = getTeamHwToken();
  if (!token) throw new Error('Operator session required.');
  const res = await fetch(`${getApiBaseUrl()}/api/team/sessions/revoke-all`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: '{}',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Failed to revoke all sessions.');
}

export async function fetchTeamSession(): Promise<TeamSessionInfo | null> {
  const token = getTeamHwToken();
  if (!token) return null;
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/team/session`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      setTeamHwToken(null);
      return null;
    }
    return (await res.json()) as TeamSessionInfo;
  } catch {
    return null;
  }
}

export async function fetchTeamAuditLogs(): Promise<AuditLogRow[]> {
  const token = getTeamHwToken();
  if (!token) return [];
  const res = await fetch(`${getApiBaseUrl()}/api/team/audit`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Unable to load security audit logs.');
  const body = (await res.json()) as { logs: AuditLogRow[] };
  return body.logs ?? [];
}

export async function regenerateTeamRecoveryCodes(totpCode: string): Promise<string[]> {
  const token = getTeamHwToken();
  if (!token) throw new Error('Hardware session expired.');
  const res = await fetch(`${getApiBaseUrl()}/api/team/recovery-codes/regenerate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ totpCode }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Failed to regenerate recovery codes.');
  return body.recoveryCodes ?? [];
}

export async function teamLogout(): Promise<void> {
  const token = getTeamHwToken();
  if (token) {
    try {
      await fetch(`${getApiBaseUrl()}/api/team/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // ignore network error during logout
    }
  }
  setTeamHwToken(null);
}

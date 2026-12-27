import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { openDatabase } from './db.js';
import {
  buildOtpAuthUri,
  decryptSecret,
  deriveEncKey,
  encryptSecret,
  generateQrDataUrl,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  timingSafeStringEqual,
  verifyTotpCode,
} from './totp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envFile);
  } catch {
    // Ignore malformed optional local .env
  }
}

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const TOTP_ISSUER = process.env.TOTP_ISSUER || 'KINETIC-8 Hardware';
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const SERVE_STATIC =
  process.env.SERVE_STATIC === 'true' ||
  (IS_PROD && process.env.SERVE_STATIC !== 'false' && fs.existsSync(path.join(DIST_DIR, 'index.html')));

// Fail-closed in production if critical cryptographic secrets or CORS allowlist are missing/weak
if (IS_PROD) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 20) {
    console.error('[kinetic8-api] FATAL: JWT_SECRET (>=20 chars) must be set in production.');
    process.exit(1);
  }
  if (!process.env.TOTP_ENC_KEY || process.env.TOTP_ENC_KEY.length < 20) {
    console.error('[kinetic8-api] FATAL: TOTP_ENC_KEY (>=20 chars) must be set in production.');
    process.exit(1);
  }
  if (!process.env.CORS_ORIGIN && !process.env.RENDER_EXTERNAL_URL) {
    console.error('[kinetic8-api] FATAL: CORS_ORIGIN must be explicitly set in production.');
    process.exit(1);
  }
}

// Secrets live strictly in server/.env (gitignored) — never exposed in frontend JS bundles.
const TOKEN_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const TOTP_ENC_KEY = deriveEncKey(process.env.TOTP_ENC_KEY || TOKEN_SECRET);
const TEAM_CODE = (process.env.TEAM_CODE || process.env.TEAM_INVITE_CODE || '').trim();

const DEFAULT_DEV_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]);
const CONFIGURED_ORIGINS = new Set(
  process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : IS_PROD
      ? []
      : DEFAULT_DEV_ORIGINS,
);
if (process.env.RENDER_EXTERNAL_URL) {
  CONFIGURED_ORIGINS.add(process.env.RENDER_EXTERNAL_URL.trim().replace(/\/+$/, ''));
}

const MAX_FAILED_ATTEMPTS = 5;
const BASE_LOCKOUT_MS = 15 * 60 * 1000;
const EXTENDED_LOCKOUT_MS = 60 * 60 * 1000;
const TEAM_CODE_LOCKOUT_MS = 30 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const ENROLL_TTL_MS = 10 * 60 * 1000;
const HW_SESSION_TTL_MS = 2 * 60 * 60 * 1000;

const db = openDatabase();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Strict HTTP security headers on every response
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Strict origin allowlist (never reflect arbitrary third-party Origin headers)
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (CONFIGURED_ORIGINS.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: false,
  }),
);
app.use(express.json({ limit: '24kb', strict: true }));

// Enforce JSON Content-Type on state-changing requests (CSRF defense-in-depth)
app.use((req, res, next) => {
  if (req.method === 'POST' && req.headers['content-type'] && !req.is('application/json')) {
    return res.status(415).json({ error: 'Content-Type must be application/json.' });
  }
  next();
});

const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});

const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded for submissions. Try again later.' },
});

const teamAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many verification attempts. Wait 15 minutes before retrying.' },
});

app.use('/api', generalLimiter);

function noStore(_req, res, next) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
}

function sanitizeText(str) {
  return String(str || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim();
}

function getUaHash(req) {
  const ua = String(req?.headers['user-agent'] || 'unknown').slice(0, 256);
  return crypto.createHash('sha256').update(ua).digest('hex').slice(0, 32);
}

function logAudit(eventType, actorEmail, detail, req) {
  try {
    const ip = req?.ip ? String(req.ip).slice(0, 45) : null;
    db.prepare(
      `INSERT INTO security_audit_logs (id, event_type, actor_email, detail, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(`aud_${crypto.randomUUID()}`, eventType, actorEmail || null, detail, ip, new Date().toISOString());
  } catch {
    // Non-fatal
  }
}

// Persistent SQLite lockout guard for TEAM_CODE attempts (survives restarts)
function checkTeamCodeLock(guardKey) {
  const row = db.prepare('SELECT value_json FROM security_state WHERE key = ?').get(guardKey);
  if (!row) return { locked: false, fails: 0 };
  try {
    const state = JSON.parse(row.value_json);
    if (state.lockedUntil && Number(state.lockedUntil) > Date.now()) {
      return {
        locked: true,
        minsLeft: Math.ceil((Number(state.lockedUntil) - Date.now()) / 60000),
      };
    }
    return { locked: false, fails: Number(state.fails || 0) };
  } catch {
    return { locked: false, fails: 0 };
  }
}

function recordTeamCodeFail(guardKey) {
  const cur = checkTeamCodeLock(guardKey);
  const fails = (cur.fails || 0) + 1;
  const lockedUntil = fails >= MAX_FAILED_ATTEMPTS ? Date.now() + TEAM_CODE_LOCKOUT_MS : null;
  db.prepare(
    `INSERT INTO security_state (key, value_json) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
  ).run(guardKey, JSON.stringify({ fails, lockedUntil }));
  return { fails, lockedUntil };
}

function clearTeamCodeGuard(guardKey) {
  db.prepare('DELETE FROM security_state WHERE key = ?').run(guardKey);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash).split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function signToken(payload, ttlMs = 1000 * 60 * 60 * 24 * 7) {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + ttlMs }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token, expectedAud) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (expectedAud && parsed.aud !== expectedAud) return null;
    return parsed;
  } catch {
    return null;
  }
}

function extractBearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

function extractUser(req) {
  const token = extractBearer(req);
  if (!token) return null;
  const payload = verifyToken(token, 'review-user');
  if (!payload || !payload.sub) return null;
  return (
    db.prepare('SELECT id, username, email, role FROM users WHERE id = ?').get(String(payload.sub)) ||
    null
  );
}

function hasClaimedOwner() {
  const row = db
    .prepare("SELECT COUNT(*) AS c FROM team_members WHERE role = 'admin_operator' AND totp_enabled = 1")
    .get();
  return Number(row?.c ?? 0) > 0;
}

function extractTeamSession(req) {
  const token = extractBearer(req);
  if (!token) return null;
  const payload = verifyToken(token, 'team-hw-access');
  if (!payload || !payload.sub || !payload.jti) return null;
  const session = db
    .prepare(
      `SELECT s.jti, s.ua_hash, s.expires_at, s.revoked, m.id, m.username, m.email, m.role, m.recovery_codes_json
       FROM team_sessions s
       INNER JOIN team_members m ON m.id = s.team_member_id
       WHERE s.jti = ? AND s.team_member_id = ?`,
    )
    .get(String(payload.jti), String(payload.sub));
  if (!session || session.revoked || Number(session.expires_at) < Date.now()) return null;

  // Bind session strictly to client User-Agent fingerprint to stop stolen-token replay
  if (session.ua_hash && !timingSafeStringEqual(session.ua_hash, getUaHash(req))) {
    db.prepare('UPDATE team_sessions SET revoked = 1 WHERE jti = ?').run(session.jti);
    logAudit('SESSION_UA_MISMATCH', session.email, 'Session revoked after client fingerprint mismatch', req);
    return null;
  }

  db.prepare('UPDATE team_sessions SET last_seen_at = ? WHERE jti = ?').run(
    new Date().toISOString(),
    String(payload.jti),
  );
  let remainingRecoveryCodes = 0;
  try {
    remainingRecoveryCodes = JSON.parse(session.recovery_codes_json || '[]').length;
  } catch {
    remainingRecoveryCodes = 0;
  }
  return {
    jti: session.jti,
    expiresAt: Number(session.expires_at),
    member: {
      id: session.id,
      username: session.username,
      email: session.email,
      role: session.role,
    },
    remainingRecoveryCodes,
  };
}

function requireAdminOperator(req, res) {
  const session = extractTeamSession(req);
  if (!session) {
    res.status(401).json({ error: 'Verified 2FA operator session required.' });
    return null;
  }
  if (session.member.role !== 'admin_operator') {
    logAudit(
      'RBAC_DENIED',
      session.member.email,
      `Non-owner attempted admin member action (${req.method} ${req.path})`,
      req,
    );
    res.status(403).json({ error: 'Only the primary operator account can perform this action.' });
    return null;
  }
  return session;
}

// --- Strict Validation Schemas (.strict() rejects extra injected keys) ---
const strongPasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters.')
  .max(128)
  .regex(/[A-Z]/, 'Password needs an uppercase letter.')
  .regex(/[a-z]/, 'Password needs a lowercase letter.')
  .regex(/[0-9]/, 'Password needs a digit.');

const registerSchema = z
  .object({
    username: z.string().trim().min(2).max(40).transform(sanitizeText),
    email: z.string().trim().email().max(120).transform((v) => v.toLowerCase()),
    password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  })
  .strict();

const loginSchema = z
  .object({
    email: z.string().trim().email().max(120).transform((v) => v.toLowerCase()),
    password: z.string().min(1).max(128),
  })
  .strict();

const reviewSchema = z
  .object({
    username: z.string().trim().min(2).max(48).transform(sanitizeText),
    rating: z.number().int().min(1).max(5),
    title: z.string().trim().min(3).max(90).transform(sanitizeText),
    message: z.string().trim().min(10).max(800).transform(sanitizeText),
  })
  .strict();

const ownerSetupSchema = z
  .object({
    teamCode: z.string().trim().min(4).max(128),
    username: z.string().trim().min(2).max(40).transform(sanitizeText),
    email: z.string().trim().email().max(120).transform((v) => v.toLowerCase()),
    password: strongPasswordSchema,
  })
  .strict();

const ownerConfirmSchema = z
  .object({
    enrollToken: z.string().min(10).max(2048),
    totpCode: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
  })
  .strict();

const addMemberSchema = z
  .object({
    teamCode: z.string().trim().min(4).max(128),
    username: z.string().trim().min(2).max(40).transform(sanitizeText),
    email: z.string().trim().email().max(120).transform((v) => v.toLowerCase()),
    password: strongPasswordSchema,
  })
  .strict();

const teamStep1Schema = z
  .object({
    email: z.string().trim().email().max(120).transform((v) => v.toLowerCase()),
    password: z.string().min(1).max(128),
  })
  .strict();

const teamStep2Schema = z
  .object({
    challengeToken: z.string().min(10).max(2048),
    totpCode: z.string().trim().max(12).optional(),
    recoveryCode: z.string().trim().max(24).optional(),
  })
  .strict();

function summarizeReviews(rows) {
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  if (rows.length === 0) return { total: 0, average: 0, distribution };
  let sum = 0;
  for (const r of rows) {
    const b = Math.min(5, Math.max(1, Number(r.rating)));
    distribution[b] += 1;
    sum += Number(r.rating);
  }
  return {
    total: rows.length,
    average: Math.round((sum / rows.length) * 10) / 10,
    distribution,
  };
}

// --- Public Health & Reviews Routes (minimal metadata exposed) ---
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'kinetic8-api',
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/auth/register', noStore, writeLimiter, (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(parsed.data.email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  const id = `usr_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO users (id, username, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, parsed.data.username, parsed.data.email, hashPassword(parsed.data.password), 'operator', now);

  const user = { id, username: parsed.data.username, email: parsed.data.email, role: 'operator' };
  const token = signToken({ sub: id, role: 'operator', aud: 'review-user' });
  return res.status(201).json({ user, token });
});

app.post('/api/auth/login', noStore, writeLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid email and password are required.' });
  }
  const row = db
    .prepare('SELECT id, username, email, role, password_hash FROM users WHERE email = ?')
    .get(parsed.data.email);
  if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  const user = { id: row.id, username: row.username, email: row.email, role: row.role };
  const token = signToken({ sub: row.id, role: row.role, aud: 'review-user' });
  return res.json({ user, token });
});

app.get('/api/auth/me', noStore, (req, res) => {
  const user = extractUser(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated.' });
  return res.json({ user });
});

app.get('/api/reviews', (req, res) => {
  const sortParam = String(req.query.sort || 'newest');
  const orderSql =
    sortParam === 'highest'
      ? 'rating DESC, created_at DESC'
      : sortParam === 'lowest'
        ? 'rating ASC, created_at DESC'
        : 'created_at DESC';

  const rows = db
    .prepare(
      `SELECT id, username, rating, title, message, verified_user, created_at FROM reviews ORDER BY ${orderSql} LIMIT 200`,
    )
    .all()
    .map((r) => ({ ...r, verified_user: Boolean(r.verified_user) }));

  return res.json({ reviews: rows, summary: summarizeReviews(rows) });
});

app.post('/api/reviews', writeLimiter, (req, res) => {
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid review submission.' });
  }
  if (parsed.data.username.length < 2 || parsed.data.title.length < 3 || parsed.data.message.length < 10) {
    return res.status(400).json({ error: 'Review fields contain unsupported characters or are too short.' });
  }

  // Anti-spam check: reject exact duplicate review submissions within 5 minutes
  const cutoffIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const dup = db
    .prepare('SELECT id FROM reviews WHERE title = ? AND message = ? AND created_at > ?')
    .get(parsed.data.title, parsed.data.message, cutoffIso);
  if (dup) {
    return res.status(429).json({ error: 'Duplicate review already submitted recently.' });
  }

  const user = extractUser(req);
  const id = `rev_${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();
  const displayName = user ? user.username : parsed.data.username;

  db.prepare(
    `INSERT INTO reviews (id, user_id, username, rating, title, message, verified_user, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    user ? user.id : null,
    displayName,
    parsed.data.rating,
    parsed.data.title,
    parsed.data.message,
    user ? 1 : 0,
    createdAt,
  );

  return res.status(201).json({
    review: {
      id,
      username: displayName,
      rating: parsed.data.rating,
      title: parsed.data.title,
      message: parsed.data.message,
      verified_user: Boolean(user),
      created_at: createdAt,
    },
  });
});

// ============================================================================
// OWNER-ONLY TEAM MANAGEMENT & 2-STEP VERIFICATION
// ============================================================================

app.get('/api/team/status', noStore, (_req, res) => {
  res.json({
    ownerClaimed: hasClaimedOwner(),
  });
});

app.post('/api/team/owner/setup', noStore, teamAuthLimiter, async (req, res) => {
  if (hasClaimedOwner()) {
    logAudit('OWNER_SETUP_BLOCKED', null, 'Blocked attempt to claim already-owned operator account', req);
    return res.status(403).json({
      error: 'Primary operator account is already claimed. Only the operator can add team members after signing in.',
    });
  }
  const guard = checkTeamCodeLock('owner_setup_guard');
  if (guard.locked) {
    return res.status(423).json({
      error: `Owner setup temporarily locked after repeated wrong team codes. Retry in ${guard.minsLeft} min.`,
    });
  }
  if (!TEAM_CODE) {
    return res.status(403).json({ error: 'TEAM_CODE is not configured on the server.' });
  }
  const parsed = ownerSetupSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup fields.' });
  }
  if (!timingSafeStringEqual(parsed.data.teamCode, TEAM_CODE)) {
    const rec = recordTeamCodeFail('owner_setup_guard');
    logAudit(
      rec.lockedUntil ? 'OWNER_SETUP_LOCKED' : 'OWNER_BAD_TEAM_CODE',
      parsed.data.email,
      rec.lockedUntil
        ? 'Owner setup locked for 30m after 5 wrong team codes'
        : `Invalid team code during owner claim (${rec.fails}/${MAX_FAILED_ATTEMPTS})`,
      req,
    );
    return res.status(403).json({ error: 'Invalid team code.' });
  }

  clearTeamCodeGuard('owner_setup_guard');
  const secret = generateTotpSecret();
  const secretEnc = encryptSecret(secret, TOTP_ENC_KEY);
  const { codes, hashes } = generateRecoveryCodes(8);
  const now = new Date().toISOString();

  const existing = db.prepare('SELECT id FROM team_members WHERE email = ?').get(parsed.data.email);
  const memberId = existing ? existing.id : `team_${crypto.randomUUID()}`;

  if (existing) {
    db.prepare(
      `UPDATE team_members
       SET username = ?, password_hash = ?, role = 'admin_operator', totp_secret_enc = ?, totp_enabled = 0, last_totp_step = -1, recovery_codes_json = ?
       WHERE id = ?`,
    ).run(parsed.data.username, hashPassword(parsed.data.password), secretEnc, JSON.stringify(hashes), memberId);
  } else {
    db.prepare(
      `INSERT INTO team_members (id, username, email, password_hash, role, totp_secret_enc, totp_enabled, recovery_codes_json, created_at)
       VALUES (?, ?, ?, ?, 'admin_operator', ?, 0, ?, ?)`,
    ).run(memberId, parsed.data.username, parsed.data.email, hashPassword(parsed.data.password), secretEnc, JSON.stringify(hashes), now);
  }

  const uri = buildOtpAuthUri(parsed.data.email, TOTP_ISSUER, secret);
  const qrDataUrl = await generateQrDataUrl(uri);
  const enrollToken = signToken({ sub: memberId, aud: 'owner-2fa-enroll' }, ENROLL_TTL_MS);

  logAudit('OWNER_SETUP_STARTED', parsed.data.email, 'Primary operator started 2FA setup', req);
  return res.status(201).json({
    enrollToken,
    manualSecret: secret,
    qrDataUrl,
    recoveryCodes: codes,
  });
});

app.post('/api/team/owner/confirm', noStore, teamAuthLimiter, (req, res) => {
  if (hasClaimedOwner()) {
    return res.status(403).json({ error: 'Primary operator account is already active.' });
  }
  const parsed = ownerConfirmSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit code.' });
  }
  const payload = verifyToken(parsed.data.enrollToken, 'owner-2fa-enroll');
  if (!payload || !payload.sub) {
    return res.status(401).json({ error: 'Owner setup session expired. Restart setup.' });
  }
  const member = db
    .prepare('SELECT id, email, totp_secret_enc, last_totp_step FROM team_members WHERE id = ?')
    .get(String(payload.sub));
  if (!member) return res.status(404).json({ error: 'Operator record missing.' });

  const secret = decryptSecret(member.totp_secret_enc, TOTP_ENC_KEY);
  if (!secret) return res.status(500).json({ error: 'Unable to decrypt TOTP key.' });

  const check = verifyTotpCode(secret, parsed.data.totpCode, member.last_totp_step, 1);
  if (!check.ok) {
    logAudit('OWNER_TOTP_FAIL', member.email, `Invalid TOTP during owner setup (${check.reason})`, req);
    return res.status(401).json({ error: 'Authenticator code did not match. Retry with current 6-digit code.' });
  }

  db.prepare("UPDATE team_members SET role = 'admin_operator', totp_enabled = 1, last_totp_step = ? WHERE id = ?").run(
    check.step,
    member.id,
  );
  logAudit('OWNER_CLAIMED', member.email, 'Primary operator claimed account; public enrollment permanently closed', req);
  return res.json({
    ok: true,
    message: 'Primary operator activated. Self-enrollment is now permanently disabled.',
  });
});

app.post('/api/team/enroll/start', noStore, (_req, res) => {
  res.status(403).json({
    error: 'Public self-enrollment is disabled. Only the primary operator can add team members.',
  });
});

app.post('/api/team/login/step1', noStore, teamAuthLimiter, (req, res) => {
  const parsed = teamStep1Schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid team email and password are required.' });
  }
  const member = db
    .prepare(
      `SELECT id, username, email, password_hash, totp_enabled, failed_attempts, locked_until
       FROM team_members WHERE email = ?`,
    )
    .get(parsed.data.email);

  if (!member || !member.totp_enabled) {
    logAudit('LOGIN_STEP1_FAIL', parsed.data.email, 'Unknown or un-enrolled team account', req);
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  if (member.locked_until && Number(member.locked_until) > Date.now()) {
    const minsLeft = Math.ceil((Number(member.locked_until) - Date.now()) / 60000);
    logAudit('LOGIN_LOCKED', member.email, `Blocked login during lockout (${minsLeft}m left)`, req);
    return res.status(423).json({
      error: `Account temporarily locked after repeated failures. Try again in ${minsLeft} min.`,
    });
  }

  if (!verifyPassword(parsed.data.password, member.password_hash)) {
    const nextFails = Number(member.failed_attempts) + 1;
    const lockDuration = nextFails >= 8 ? EXTENDED_LOCKOUT_MS : BASE_LOCKOUT_MS;
    const lockUntil = nextFails >= MAX_FAILED_ATTEMPTS ? Date.now() + lockDuration : null;
    db.prepare('UPDATE team_members SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
      nextFails,
      lockUntil,
      member.id,
    );
    logAudit(
      lockUntil ? 'ACCOUNT_LOCKED' : 'LOGIN_STEP1_FAIL',
      member.email,
      lockUntil
        ? `Account locked for ${Math.round(lockDuration / 60000)}m after ${nextFails} failed attempts`
        : `Step 1 password mismatch (attempt ${nextFails}/${MAX_FAILED_ATTEMPTS})`,
      req,
    );
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  const challengeToken = signToken(
    { sub: member.id, uaHash: getUaHash(req), aud: 'team-2fa-challenge' },
    CHALLENGE_TTL_MS,
  );
  logAudit('LOGIN_STEP1_OK', member.email, 'Step 1 passed; awaiting Step 2 TOTP/recovery code', req);
  return res.json({
    requiresTwoFactor: true,
    challengeToken,
    challengeExpiresInSec: Math.round(CHALLENGE_TTL_MS / 1000),
    hintEmail: member.email.replace(/(^.).+(@.+)/, '$1***$2'),
  });
});

app.post('/api/team/login/step2', noStore, teamAuthLimiter, (req, res) => {
  const parsed = teamStep2Schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Challenge token and verification code are required.' });
  }
  const payload = verifyToken(parsed.data.challengeToken, 'team-2fa-challenge');
  if (!payload || !payload.sub) {
    return res.status(401).json({ error: 'Verification challenge expired. Restart Step 1.' });
  }
  if (payload.uaHash && !timingSafeStringEqual(payload.uaHash, getUaHash(req))) {
    logAudit('CHALLENGE_UA_MISMATCH', null, '2FA challenge token presented from different client fingerprint', req);
    return res.status(401).json({ error: 'Verification session invalid. Restart Step 1.' });
  }

  const member = db
    .prepare(
      `SELECT id, username, email, role, totp_secret_enc, totp_enabled, last_totp_step,
              recovery_codes_json, failed_attempts, locked_until
       FROM team_members WHERE id = ?`,
    )
    .get(String(payload.sub));

  if (!member || !member.totp_enabled) {
    return res.status(401).json({ error: 'Team operator unavailable.' });
  }
  if (member.locked_until && Number(member.locked_until) > Date.now()) {
    return res.status(423).json({ error: 'Account temporarily locked. Try again later.' });
  }

  let verifiedMethod = null;
  let nextRecoveryHashes = null;
  let matchedTotpStep = member.last_totp_step;

  if (parsed.data.totpCode) {
    const secret = decryptSecret(member.totp_secret_enc, TOTP_ENC_KEY);
    if (!secret) return res.status(500).json({ error: 'Server TOTP decryption error.' });
    const resCheck = verifyTotpCode(secret, parsed.data.totpCode, member.last_totp_step, 1);
    if (resCheck.ok) {
      verifiedMethod = 'totp';
      matchedTotpStep = resCheck.step;
    } else if (resCheck.reason === 'replayed') {
      logAudit('TOTP_REPLAY_BLOCKED', member.email, 'Reused 6-digit TOTP code rejected', req);
      return res.status(401).json({ error: 'That code was already used. Wait for the next 30-second code.' });
    }
  } else if (parsed.data.recoveryCode) {
    const targetHash = hashRecoveryCode(parsed.data.recoveryCode);
    let hashes = [];
    try {
      hashes = JSON.parse(member.recovery_codes_json || '[]');
    } catch {
      hashes = [];
    }
    const matchIdx = hashes.findIndex((h) => timingSafeStringEqual(h, targetHash));
    if (matchIdx >= 0) {
      verifiedMethod = 'recovery_code';
      nextRecoveryHashes = hashes.filter((_, idx) => idx !== matchIdx);
    }
  }

  if (!verifiedMethod) {
    const nextFails = Number(member.failed_attempts) + 1;
    const lockDuration = nextFails >= 8 ? EXTENDED_LOCKOUT_MS : BASE_LOCKOUT_MS;
    const lockUntil = nextFails >= MAX_FAILED_ATTEMPTS ? Date.now() + lockDuration : null;
    db.prepare('UPDATE team_members SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
      nextFails,
      lockUntil,
      member.id,
    );
    logAudit(
      lockUntil ? 'ACCOUNT_LOCKED' : 'LOGIN_STEP2_FAIL',
      member.email,
      lockUntil
        ? `Locked for ${Math.round(lockDuration / 60000)}m after ${nextFails} failed 2FA attempts`
        : `Step 2 verification failed (attempt ${nextFails}/${MAX_FAILED_ATTEMPTS})`,
      req,
    );
    return res.status(401).json({ error: 'Invalid verification code.' });
  }

  if (verifiedMethod === 'recovery_code') {
    db.prepare(
      'UPDATE team_members SET failed_attempts = 0, locked_until = NULL, recovery_codes_json = ? WHERE id = ?',
    ).run(JSON.stringify(nextRecoveryHashes), member.id);
  } else {
    db.prepare(
      'UPDATE team_members SET failed_attempts = 0, locked_until = NULL, last_totp_step = ? WHERE id = ?',
    ).run(matchedTotpStep, member.id);
  }

  const jti = `hw_${crypto.randomUUID()}`;
  const expiresAt = Date.now() + HW_SESSION_TTL_MS;
  const nowIso = new Date().toISOString();
  const uaHash = getUaHash(req);
  db.prepare(
    `INSERT INTO team_sessions (jti, team_member_id, ua_hash, expires_at, revoked, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`,
  ).run(jti, member.id, uaHash, expiresAt, nowIso, nowIso);

  const hwToken = signToken(
    { sub: member.id, jti, role: member.role, aud: 'team-hw-access' },
    HW_SESSION_TTL_MS,
  );

  let remainingRecoveryCodes = 0;
  try {
    remainingRecoveryCodes = nextRecoveryHashes
      ? nextRecoveryHashes.length
      : JSON.parse(member.recovery_codes_json || '[]').length;
  } catch {
    remainingRecoveryCodes = 0;
  }

  logAudit(
    'HARDWARE_UNLOCKED',
    member.email,
    `2FA passed (${verifiedMethod}); ${member.role} session issued (2h TTL, UA-bound)`,
    req,
  );

  return res.json({
    hwToken,
    expiresAt,
    verifiedMethod,
    remainingRecoveryCodes,
    member: {
      id: member.id,
      username: member.username,
      email: member.email,
      role: member.role,
    },
  });
});

app.get('/api/team/session', noStore, (req, res) => {
  const session = extractTeamSession(req);
  if (!session) return res.status(401).json({ error: 'Hardware session invalid or expired.' });
  return res.json(session);
});

// --- OWNER-ONLY (admin_operator) Team Member & Active Session Management ---
app.get('/api/team/members', noStore, (req, res) => {
  const admin = requireAdminOperator(req, res);
  if (!admin) return;
  const members = db
    .prepare(
      `SELECT id, username, email, role, totp_enabled, failed_attempts, locked_until, created_at
       FROM team_members
       ORDER BY CASE WHEN role = 'admin_operator' THEN 0 ELSE 1 END, created_at ASC`,
    )
    .all()
    .map((m) => ({
      ...m,
      totp_enabled: Boolean(m.totp_enabled),
      locked: Boolean(m.locked_until && Number(m.locked_until) > Date.now()),
    }));
  return res.json({ members });
});

app.post('/api/team/members', noStore, teamAuthLimiter, async (req, res) => {
  const admin = requireAdminOperator(req, res);
  if (!admin) return;
  const guard = checkTeamCodeLock('member_add_guard');
  if (guard.locked) {
    return res.status(423).json({
      error: `Member creation temporarily locked after repeated wrong team codes. Retry in ${guard.minsLeft} min.`,
    });
  }
  if (!TEAM_CODE) {
    return res.status(403).json({ error: 'TEAM_CODE is not configured in server/.env.' });
  }
  const parsed = addMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid member details.' });
  }
  if (!timingSafeStringEqual(parsed.data.teamCode, TEAM_CODE)) {
    const rec = recordTeamCodeFail('member_add_guard');
    logAudit(
      'MEMBER_ADD_BAD_CODE',
      admin.member.email,
      `Invalid team code while adding ${parsed.data.email} (${rec.fails}/${MAX_FAILED_ATTEMPTS})`,
      req,
    );
    return res.status(403).json({ error: 'Invalid team code confirmation.' });
  }
  clearTeamCodeGuard('member_add_guard');

  const existing = db.prepare('SELECT id FROM team_members WHERE email = ?').get(parsed.data.email);
  if (existing) {
    return res.status(409).json({ error: 'A team member with this email already exists.' });
  }

  const memberId = `team_${crypto.randomUUID()}`;
  const secret = generateTotpSecret();
  const secretEnc = encryptSecret(secret, TOTP_ENC_KEY);
  const { codes, hashes } = generateRecoveryCodes(8);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO team_members (id, username, email, password_hash, role, totp_secret_enc, totp_enabled, recovery_codes_json, created_at)
     VALUES (?, ?, ?, ?, 'team_member', ?, 1, ?, ?)`,
  ).run(memberId, parsed.data.username, parsed.data.email, hashPassword(parsed.data.password), secretEnc, JSON.stringify(hashes), now);

  const uri = buildOtpAuthUri(parsed.data.email, TOTP_ISSUER, secret);
  const qrDataUrl = await generateQrDataUrl(uri);

  logAudit('MEMBER_ADDED', admin.member.email, `Operator added team member ${parsed.data.email}`, req);
  return res.status(201).json({
    member: {
      id: memberId,
      username: parsed.data.username,
      email: parsed.data.email,
      role: 'team_member',
      totp_enabled: true,
      created_at: now,
    },
    manualSecret: secret,
    qrDataUrl,
    recoveryCodes: codes,
  });
});

app.delete('/api/team/members/:id', noStore, (req, res) => {
  const admin = requireAdminOperator(req, res);
  if (!admin) return;
  const targetId = String(req.params.id);
  if (targetId === admin.member.id) {
    return res.status(400).json({ error: 'Primary operator cannot delete their own active account.' });
  }
  const target = db.prepare('SELECT id, email, role FROM team_members WHERE id = ?').get(targetId);
  if (!target) return res.status(404).json({ error: 'Team member not found.' });
  if (target.role === 'admin_operator') {
    return res.status(403).json({ error: 'Cannot remove another primary operator account.' });
  }

  db.prepare('UPDATE team_sessions SET revoked = 1 WHERE team_member_id = ?').run(targetId);
  db.prepare('DELETE FROM team_members WHERE id = ?').run(targetId);
  logAudit('MEMBER_REMOVED', admin.member.email, `Removed team member ${target.email} and revoked sessions`, req);
  return res.json({ ok: true });
});

app.post('/api/team/members/:id/unlock', noStore, (req, res) => {
  const admin = requireAdminOperator(req, res);
  if (!admin) return;
  const targetId = String(req.params.id);
  const target = db.prepare('SELECT id, email FROM team_members WHERE id = ?').get(targetId);
  if (!target) return res.status(404).json({ error: 'Team member not found.' });
  db.prepare('UPDATE team_members SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(targetId);
  logAudit('MEMBER_UNLOCKED', admin.member.email, `Cleared brute-force lockout for ${target.email}`, req);
  return res.json({ ok: true });
});

// Active Sessions inspection + Panic Revoke All (Owner Only)
app.get('/api/team/sessions', noStore, (req, res) => {
  const admin = requireAdminOperator(req, res);
  if (!admin) return;
  const now = Date.now();
  const rows = db
    .prepare(
      `SELECT s.jti, s.created_at, s.last_seen_at, s.expires_at, m.username, m.email, m.role
       FROM team_sessions s
       INNER JOIN team_members m ON m.id = s.team_member_id
       WHERE s.revoked = 0 AND s.expires_at > ?
       ORDER BY s.last_seen_at DESC`,
    )
    .all(now)
    .map((r) => ({
      ...r,
      current: r.jti === admin.jti,
    }));
  return res.json({ sessions: rows });
});

app.post('/api/team/sessions/revoke-all', noStore, (req, res) => {
  const admin = requireAdminOperator(req, res);
  if (!admin) return;
  db.prepare('UPDATE team_sessions SET revoked = 1 WHERE revoked = 0').run();
  logAudit('PANIC_REVOKE_ALL', admin.member.email, 'Owner revoked ALL active team hardware sessions', req);
  return res.json({ ok: true });
});

app.post('/api/team/sessions/:jti/revoke', noStore, (req, res) => {
  const admin = requireAdminOperator(req, res);
  if (!admin) return;
  const targetJti = String(req.params.jti);
  db.prepare('UPDATE team_sessions SET revoked = 1 WHERE jti = ?').run(targetJti);
  logAudit('SESSION_REVOKED', admin.member.email, `Owner revoked session ${targetJti.slice(0, 10)}…`, req);
  return res.json({ ok: true });
});

app.get('/api/team/audit', noStore, (req, res) => {
  const session = extractTeamSession(req);
  if (!session) return res.status(401).json({ error: '2FA hardware session required.' });
  const logs = db
    .prepare(
      'SELECT id, event_type, actor_email, detail, created_at FROM security_audit_logs ORDER BY created_at DESC LIMIT 40',
    )
    .all();
  return res.json({ logs });
});

app.post('/api/team/recovery-codes/regenerate', noStore, teamAuthLimiter, (req, res) => {
  const session = extractTeamSession(req);
  if (!session) return res.status(401).json({ error: '2FA hardware session required.' });
  const totpCode = String(req.body?.totpCode || '').trim();
  const member = db
    .prepare('SELECT id, email, totp_secret_enc, last_totp_step FROM team_members WHERE id = ?')
    .get(session.member.id);
  const secret = member ? decryptSecret(member.totp_secret_enc, TOTP_ENC_KEY) : null;
  if (!member || !secret) return res.status(500).json({ error: 'TOTP key unavailable.' });
  const check = verifyTotpCode(secret, totpCode, member.last_totp_step, 1);
  if (!check.ok) {
    return res.status(401).json({ error: 'Confirm with a live 6-digit authenticator code to rotate recovery codes.' });
  }
  const { codes, hashes } = generateRecoveryCodes(8);
  db.prepare('UPDATE team_members SET recovery_codes_json = ?, last_totp_step = ? WHERE id = ?').run(
    JSON.stringify(hashes),
    check.step,
    member.id,
  );
  logAudit('RECOVERY_ROTATED', member.email, 'Regenerated 8 single-use backup recovery codes', req);
  return res.json({ recoveryCodes: codes });
});

app.post('/api/team/logout', noStore, (req, res) => {
  const session = extractTeamSession(req);
  if (session) {
    db.prepare('UPDATE team_sessions SET revoked = 1 WHERE jti = ?').run(session.jti);
    logAudit('HARDWARE_LOCKED', session.member.email, 'Operator revoked hardware session', req);
  }
  return res.json({ ok: true });
});

// Single-service production static serving (serves built Vite dist/ alongside /api/*)
if (SERVE_STATIC && fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  app.use(
    express.static(DIST_DIR, {
      index: false,
      maxAge: '1d',
    }),
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, HOST, () => {
  console.log(
    `[kinetic8-api] Listening on http://${HOST}:${PORT} (Hardened SQLite + Owner-Only 2FA${SERVE_STATIC ? ' + Static UI' : ''})`,
  );
});

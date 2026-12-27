import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'data');
const defaultDbPath = path.join(dataDir, 'kinetic8.db');

export function openDatabase(dbPath = process.env.SQLITE_DB_PATH || defaultDbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'operator',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      user_id TEXT NULL,
      username TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      verified_user INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS team_members (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'hardware_operator',
      totp_secret_enc TEXT NOT NULL,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      last_totp_step INTEGER NOT NULL DEFAULT -1,
      recovery_codes_json TEXT NOT NULL DEFAULT '[]',
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS team_sessions (
      jti TEXT PRIMARY KEY,
      team_member_id TEXT NOT NULL,
      ua_hash TEXT NULL,
      expires_at INTEGER NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      FOREIGN KEY (team_member_id) REFERENCES team_members(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS security_state (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      actor_email TEXT NULL,
      detail TEXT NOT NULL,
      ip TEXT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_reviews_created ON reviews(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reviews_rating ON reviews(rating DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON security_audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_team_sessions_member ON team_sessions(team_member_id);
  `);

  // Safe migration if existing DB predates ua_hash column
  const cols = db.prepare('PRAGMA table_info(team_sessions)').all();
  if (!cols.some((c) => c.name === 'ua_hash')) {
    db.exec('ALTER TABLE team_sessions ADD COLUMN ua_hash TEXT NULL;');
  }

  return db;
}

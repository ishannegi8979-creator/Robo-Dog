import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { openDatabase } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envFile);
  } catch {
    // ignore
  }
}
import {
  buildOtpAuthUri,
  deriveEncKey,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
} from './totp.js';

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

async function main() {
  if (!process.env.TOTP_ENC_KEY && !process.env.JWT_SECRET) {
    console.error(
      '\nERROR: Set TOTP_ENC_KEY (and JWT_SECRET) in your environment before running team:init so encrypted TOTP secrets survive restarts.\n',
    );
    process.exit(1);
  }

  const key = deriveEncKey(process.env.TOTP_ENC_KEY || process.env.JWT_SECRET);
  const rl = readline.createInterface({ input, output });
  try {
    console.log('\n=== KINETIC-8 Team Hardware Operator Setup (2-Step Verification) ===\n');
    const username = (await rl.question('Operator name: ')).trim();
    const email = (await rl.question('Operator email: ')).trim().toLowerCase();
    const password = await rl.question('Strong password (10+ chars, upper/lower/digit): ');

    if (
      username.length < 2 ||
      !email.includes('@') ||
      password.length < 10 ||
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password) ||
      !/[0-9]/.test(password)
    ) {
      throw new Error('Password or fields did not meet security requirements.');
    }

    const db = openDatabase();
    const secret = generateTotpSecret();
    const secretEnc = encryptSecret(secret, key);
    const { codes, hashes } = generateRecoveryCodes(8);
    const id = `team_${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO team_members (id, username, email, password_hash, role, totp_secret_enc, totp_enabled, recovery_codes_json, created_at)
       VALUES (?, ?, ?, ?, 'admin_operator', ?, 1, ?, ?)
       ON CONFLICT(email) DO UPDATE SET
         username = excluded.username,
         password_hash = excluded.password_hash,
         role = 'admin_operator',
         totp_secret_enc = excluded.totp_secret_enc,
         totp_enabled = 1,
         last_totp_step = -1,
         recovery_codes_json = excluded.recovery_codes_json,
         failed_attempts = 0,
         locked_until = NULL`,
    ).run(id, username, email, hashPassword(password), secretEnc, JSON.stringify(hashes), now);

    db.prepare(
      `INSERT INTO security_audit_logs (id, event_type, actor_email, detail, ip, created_at)
       VALUES (?, 'CLI_TEAM_PROVISIONED', ?, 'Provisioned via local CLI setup-team.js', 'localhost', ?)`,
    ).run(`aud_${crypto.randomUUID()}`, email, now);

    const uri = buildOtpAuthUri(email, process.env.TOTP_ISSUER || 'KINETIC-8 Hardware', secret);
    console.log('\nOperator saved securely with AES-256-GCM encrypted TOTP key.');
    console.log('\n1. Add this Base32 key to Google Authenticator / Authy / 1Password:');
    console.log(`   ${secret}`);
    console.log('\n   Or import this otpauth URI:');
    console.log(`   ${uri}`);
    console.log('\n2. Save these 8 single-use recovery codes offline (shown ONCE):');
    for (const c of codes) console.log(`   - ${c}`);
    console.log('');
    db.close();
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error('Setup failed:', err.message);
  process.exit(1);
});

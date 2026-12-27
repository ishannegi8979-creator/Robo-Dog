import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/db.js';
import {
  computeHotp,
  decryptSecret,
  deriveEncKey,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from '../server/totp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const config = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'shared', 'robot-config.json'), 'utf8'),
);

const EXPECTED_JOINTS = [
  'front_left_hip',
  'front_left_knee',
  'front_right_hip',
  'front_right_knee',
  'rear_left_hip',
  'rear_left_knee',
  'rear_right_hip',
  'rear_right_knee',
];

function solveLegIK(dz, dy, dims) {
  const L1 = dims.thighLength;
  const L2 = dims.shinLength;
  const d = Math.hypot(dz, dy);
  const phi = Math.atan2(-dz, -dy);
  const cosBeta = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const hipRad = phi + Math.acos(cosBeta);
  const cosGamma = Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)));
  const kneeRelRad = -(Math.PI - Math.acos(cosGamma));
  return {
    hipWorldDeg: (hipRad * 180) / Math.PI,
    kneeRelDeg: (kneeRelRad * 180) / Math.PI,
  };
}

function solveLegFK(hipWorldDeg, kneeRelDeg, dims) {
  const h = (hipWorldDeg * Math.PI) / 180;
  const w = ((hipWorldDeg + kneeRelDeg) * Math.PI) / 180;
  const kneeY = -dims.thighLength * Math.cos(h);
  const kneeZ = -dims.thighLength * Math.sin(h);
  return {
    footY: kneeY - dims.shinLength * Math.cos(w),
    footZ: kneeZ - dims.shinLength * Math.sin(w),
  };
}

test('shared robot-config defines exact 8-servo quadruped architecture', () => {
  assert.equal(config.architecture, '8-servo-quadruped');
  assert.equal(config.joints.length, 8);
  assert.deepEqual(
    config.joints.map((j) => j.id),
    EXPECTED_JOINTS,
  );
  assert.equal(new Set(config.joints.map((j) => j.pcaChannel)).size, 8);
  assert.equal(new Set(config.joints.map((j) => j.gpioPin)).size, 8);

  for (const j of config.joints) {
    assert.ok(j.minAngle < j.neutralAngle, `${j.id} min < neutral`);
    assert.ok(j.neutralAngle < j.maxAngle, `${j.id} neutral < max`);
    assert.ok(j.direction === 1 || j.direction === -1, `${j.id} direction`);
  }
});

test('2-DOF elbow-back IK/FK round-trip matches neutral stance', () => {
  const dims = config.dimensions;
  const targetZ = dims.neutralFootOffsetZ;
  const targetY = -dims.neutralBodyHeight;
  const ik = solveLegIK(targetZ, targetY, dims);

  assert.ok(Math.abs(ik.hipWorldDeg - dims.standHipDeg) < 1.0, `hip mismatch: ${ik.hipWorldDeg}`);
  assert.ok(Math.abs(ik.kneeRelDeg - dims.standKneeDeg) < 1.0, `knee mismatch: ${ik.kneeRelDeg}`);

  const fk = solveLegFK(ik.hipWorldDeg, ik.kneeRelDeg, dims);
  assert.ok(Math.abs(fk.footZ - targetZ) < 1e-4, `footZ mismatch: ${fk.footZ} vs ${targetZ}`);
  assert.ok(Math.abs(fk.footY - targetY) < 1e-4, `footY mismatch: ${fk.footY} vs ${targetY}`);
});

test('SQLite database initializes schema and persists reviews cleanly', () => {
  const db = openDatabase(':memory:');
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO reviews (id, user_id, username, rating, title, message, verified_user, created_at)
     VALUES (?, NULL, ?, ?, ?, ?, 0, ?)`,
  ).run('rev_1', 'Test Engineer', 5, 'Solid gait math', 'Verified kinematics and smooth 3D control.', now);

  const rows = db.prepare('SELECT id, username, rating, title FROM reviews').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].rating, 5);
  assert.equal(rows[0].username, 'Test Engineer');

  // Verify CHECK constraint enforces rating 1..5
  assert.throws(() => {
    db.prepare(
      `INSERT INTO reviews (id, user_id, username, rating, title, message, verified_user, created_at)
       VALUES (?, NULL, ?, ?, ?, ?, 0, ?)`,
    ).run('rev_bad', 'X', 9, 'Bad', 'Should fail constraint check.', now);
  });

  db.close();
});

test('ESP32 firmware mirrors all 8 joint IDs from shared config', () => {
  const header = fs.readFileSync(
    path.join(rootDir, 'firmware', 'esp32_quadruped', 'robot_config.h'),
    'utf8',
  );
  for (const id of EXPECTED_JOINTS) {
    assert.ok(header.includes(`"${id}"`), `firmware robot_config.h missing joint ${id}`);
  }
});

test('RFC 6238 TOTP verifies live codes, blocks replay, and encrypts secrets at rest', () => {
  const secret = generateTotpSecret();
  const nowMs = 1700000000000;
  const step = Math.floor(nowMs / 1000 / 30);
  const liveCode = computeHotp(secret, step, 6);

  // Valid fresh code passes
  const first = verifyTotpCode(secret, liveCode, -1, 1, nowMs);
  assert.equal(first.ok, true);
  assert.equal(first.step, step);

  // Replay of exact same step is rejected
  const replay = verifyTotpCode(secret, liveCode, first.step, 1, nowMs);
  assert.equal(replay.ok, false);
  assert.equal(replay.reason, 'replayed');

  // AES-256-GCM encryption/decryption round-trip
  const key = deriveEncKey('unit-test-encryption-key-material');
  const enc = encryptSecret(secret, key);
  assert.notEqual(enc, secret);
  assert.equal(decryptSecret(enc, key), secret);
  assert.equal(decryptSecret(enc, deriveEncKey('wrong-key')), null);

  // Recovery codes generate unique hashed tokens
  const { codes, hashes } = generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  assert.equal(new Set(hashes).size, 8);
  assert.equal(hashRecoveryCode(codes[0]), hashes[0]);
});

test('joystick vector calibration handles deadzone, axis inversion, and expo curve', () => {
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const evalStick = (nx, ny, deadPct, invertX, invertY) => {
    const x = nx * (invertX ? -1 : 1);
    const y = ny * (invertY ? -1 : 1);
    const mag = Math.min(1, Math.hypot(x, y));
    const dead = deadPct / 100;
    if (mag < dead) return { sector: null, eff: 0 };
    const lin = (mag - dead) / (1 - dead);
    const eff = clamp(0.35 * lin + 0.65 * Math.pow(lin, 2.2), 0, 1);
    const sector = Math.abs(y) >= Math.abs(x) ? (y >= 0 ? 'forward' : 'backward') : x < 0 ? 'turn_left' : 'turn_right';
    return { sector, eff };
  };

  assert.equal(evalStick(0.1, 0.1, 20, false, false).sector, null);
  assert.equal(evalStick(0.8, 0.1, 20, false, false).sector, 'turn_right');
  assert.equal(evalStick(0.8, 0.1, 20, true, false).sector, 'turn_left');
  assert.equal(evalStick(0.0, 0.9, 20, false, true).sector, 'backward');
  const mid = evalStick(0, 0.6, 20, false, false).eff;
  const full = evalStick(0, 1.0, 20, false, false).eff;
  assert.ok(mid > 0 && mid < full && full === 1);
});

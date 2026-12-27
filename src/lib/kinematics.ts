import type {
  GaitMode,
  JointAngleMap,
  JointConfig,
  JointId,
  LegId,
  MovementCommand,
  RobotConfig,
  RobotDimensions,
} from '@/types/robot';
import { clampJointAngle, getJointConfigMap } from './robotConfig';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export interface LegAnglesRad {
  hipRad: number;
  kneeRad: number;
}

export interface SolvedBodyPose {
  /** World vertical height of the torso center (derived from actual FK foot contacts). */
  bodyHeight: number;
  /** Torso pitch angle around +X (radians; positive tips nose down). */
  pitchRad: number;
  /** Subtle body roll angle around +Z (radians). */
  rollRad: number;
  /** Subtle forward-back visual bob in local Z (meters/scene units). */
  shiftZ: number;
  /** Visual yaw progress indicator during turning gaits. */
  yawHintRad: number;
  /** Per-leg foot contact flags (true = stance on floor, false = lifted swing). */
  footContact: Record<LegId, boolean>;
}

export interface GaitEvaluation {
  angles: JointAngleMap;
  pose: SolvedBodyPose;
}

const LEG_PAIRS: Array<{ leg: LegId; hipId: JointId; kneeId: JointId; isLeft: boolean; isFront: boolean }> = [
  { leg: 'front_left', hipId: 'front_left_hip', kneeId: 'front_left_knee', isLeft: true, isFront: true },
  { leg: 'front_right', hipId: 'front_right_hip', kneeId: 'front_right_knee', isLeft: false, isFront: true },
  { leg: 'rear_left', hipId: 'rear_left_hip', kneeId: 'rear_left_knee', isLeft: true, isFront: false },
  { leg: 'rear_right', hipId: 'rear_right_hip', kneeId: 'rear_right_knee', isLeft: false, isFront: false },
];

export { LEG_PAIRS };

/**
 * 2-DOF planar inverse kinematics for one elbow-back leg in the sagittal plane.
 * Coordinate convention (Three.js right-handed, snout = +Z, up = +Y, left = +X):
 *   - Positive rotation.x swings a hanging (-Y) link BACKWARD toward -Z.
 *   - dz: target foot offset along +Z relative to hip center.
 *   - dy: target foot offset along +Y relative to hip center (negative below hip).
 */
export function solveLegIK(
  dz: number,
  dy: number,
  dims: RobotDimensions,
): { hipWorldDeg: number; kneeRelDeg: number; reachable: boolean } {
  const L1 = Math.max(0.2, dims.thighLength);
  const L2 = Math.max(0.2, dims.shinLength);
  const minReach = Math.abs(L1 - L2) + 0.04;
  const maxReach = L1 + L2 - 0.04;

  const rawDist = Math.hypot(dz, dy);
  const reachable = rawDist >= minReach && rawDist <= maxReach;
  const d = Math.min(maxReach, Math.max(minReach, rawDist));

  // Angle from straight down (-Y) toward backward (-Z)
  const phi = Math.atan2(-dz, -dy);

  const cosBeta = clampUnit((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d));
  const beta = Math.acos(cosBeta);
  const hipRad = phi + beta; // Elbow-back: knee positioned rearward of hip line

  const cosGamma = clampUnit((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2));
  const gamma = Math.acos(cosGamma);
  const kneeRelRad = -(Math.PI - gamma); // Negative swings shin forward under hip

  return {
    hipWorldDeg: hipRad * RAD2DEG,
    kneeRelDeg: kneeRelRad * RAD2DEG,
    reachable,
  };
}

/**
 * 2-DOF planar forward kinematics returning knee and foot center coordinates
 * in the hip-local sagittal plane (z, y).
 */
export function solveLegFK(
  hipWorldDeg: number,
  kneeRelDeg: number,
  dims: RobotDimensions,
): { kneeZ: number; kneeY: number; footZ: number; footY: number } {
  const L1 = dims.thighLength;
  const L2 = dims.shinLength;
  const h = hipWorldDeg * DEG2RAD;
  const w = (hipWorldDeg + kneeRelDeg) * DEG2RAD;

  const kneeY = -L1 * Math.cos(h);
  const kneeZ = -L1 * Math.sin(h);
  const footY = kneeY - L2 * Math.cos(w);
  const footZ = kneeZ - L2 * Math.sin(w);

  return { kneeZ, kneeY, footZ, footY };
}

/**
 * Converts logical kinematic angle (deg) to physical/protocol servo angle (deg)
 * using the single shared JointConfig.
 */
export function logicalToServoAngle(
  logicalDeg: number,
  standLogicalDeg: number,
  joint: JointConfig,
): number {
  const delta = logicalDeg - standLogicalDeg;
  const raw = joint.neutralAngle + joint.calibrationOffset + joint.direction * delta;
  return clampJointAngle(joint, raw);
}

/**
 * Converts physical/protocol servo angle (deg) back to 3D rig logical angle (deg).
 * Guaranteed 1:1 inverse of logicalToServoAngle inside valid angle limits.
 */
export function servoToLogicalAngle(
  servoDeg: number,
  standLogicalDeg: number,
  joint: JointConfig,
): number {
  return standLogicalDeg + joint.direction * (servoDeg - joint.neutralAngle - joint.calibrationOffset);
}

/**
 * Computes exact body height & pitch from live 8-servo angles so stance feet
 * rest cleanly on the ground plane (y = 0) instead of floating or sinking.
 */
export function computeBodyPoseFromAngles(
  angles: JointAngleMap,
  cfg: RobotConfig,
  footContact?: Record<LegId, boolean>,
): SolvedBodyPose {
  const jMap = getJointConfigMap(cfg);
  const dims = cfg.dimensions;
  const standHip = dims.standHipDeg;
  const standKnee = dims.standKneeDeg;

  const footYByLeg = {} as Record<LegId, number>;
  for (const item of LEG_PAIRS) {
    const hipL = servoToLogicalAngle(angles[item.hipId], standHip, jMap[item.hipId]);
    const kneeL = servoToLogicalAngle(angles[item.kneeId], standKnee, jMap[item.kneeId]);
    const fk = solveLegFK(hipL, kneeL, dims);
    footYByLeg[item.leg] = fk.footY - dims.footRadius;
  }

  // Average front and rear lowest/stance feet (more negative = lower relative to hip)
  const frontDepth = Math.min(footYByLeg.front_left, footYByLeg.front_right);
  const rearDepth = Math.min(footYByLeg.rear_left, footYByLeg.rear_right);

  const frontDrop = -frontDepth;
  const rearDrop = -rearDepth;
  const bodyHeight = Math.max(dims.footRadius + 0.25, (frontDrop + rearDrop) * 0.5);

  // Positive pitchRad (around +X) tips nose (+Z) downward toward -Y.
  // So if frontDrop < rearDrop (front shorter / rear taller), nose tips DOWN (positive pitchRad).
  const pitchRad = Math.atan2(rearDrop - frontDrop, dims.hipSpacingZ);

  const leftDrop = (-footYByLeg.front_left - footYByLeg.rear_left) * 0.5;
  const rightDrop = (-footYByLeg.front_right - footYByLeg.rear_right) * 0.5;
  const rollRad = clampRange(Math.atan2(leftDrop - rightDrop, dims.hipSpacingX) * 0.35, -0.18, 0.18);

  return {
    bodyHeight,
    pitchRad: clampRange(pitchRad, -0.65, 0.65),
    rollRad,
    shiftZ: 0,
    yawHintRad: 0,
    footContact: footContact ?? {
      front_left: true,
      front_right: true,
      rear_left: true,
      rear_right: true,
    },
  };
}

/**
 * Generates foot trajectory (dz, dy, stanceContact) for one normalized gait cycle phase [0, 1).
 */
function sampleGaitFoot(
  phase: number,
  strideHalf: number,
  liftHeight: number,
  dutyFactor: number,
  baseZ: number,
  baseY: number,
): { dz: number; dy: number; isStance: boolean } {
  const p = ((phase % 1) + 1) % 1;
  if (p < dutyFactor) {
    // Stance phase: foot sweeps backward while planted on ground
    const s = p / dutyFactor;
    return {
      dz: baseZ + strideHalf * (1 - 2 * s),
      dy: baseY,
      isStance: true,
    };
  }
  // Swing phase: cycloid-like smooth lift and forward recovery
  const s = (p - dutyFactor) / (1 - dutyFactor);
  const swingX = -Math.cos(Math.PI * s); // -1 -> +1 smoothly
  const lift = Math.sin(Math.PI * s);
  const smoothLift = lift * lift * (3 - 2 * lift); // softened lift profile
  return {
    dz: baseZ + strideHalf * swingX,
    dy: baseY + liftHeight * smoothLift,
    isStance: false,
  };
}

function getGaitParameters(gait: GaitMode): {
  dutyFactor: number;
  baseFreqHz: number;
  baseStride: number;
  baseLift: number;
  offsets: Record<LegId, number>;
} {
  switch (gait) {
    case 'crawl':
      return {
        dutyFactor: 0.78,
        baseFreqHz: 0.52,
        baseStride: 0.24,
        baseLift: 0.16,
        offsets: { front_left: 0, rear_right: 0.25, front_right: 0.5, rear_left: 0.75 },
      };
    case 'walk':
      return {
        dutyFactor: 0.68,
        baseFreqHz: 0.85,
        baseStride: 0.30,
        baseLift: 0.22,
        offsets: { front_left: 0, rear_right: 0.5, front_right: 0.25, rear_left: 0.75 },
      };
    case 'trot':
    default:
      return {
        dutyFactor: 0.54,
        baseFreqHz: 1.25,
        baseStride: 0.34,
        baseLift: 0.25,
        offsets: { front_left: 0, rear_right: 0, front_right: 0.5, rear_left: 0.5 },
      };
  }
}

export function getCycleFrequencyHz(command: MovementCommand, gait: GaitMode, speed: number): number {
  const s = clampRange(speed / 100, 0.12, 1.0);
  if (command === 'forward' || command === 'backward' || command === 'turn_left' || command === 'turn_right') {
    const base = getGaitParameters(gait).baseFreqHz;
    return base * (0.45 + 0.95 * s);
  }
  if (command === 'wave') return 0.9 + 0.6 * s;
  if (command === 'dance') return 0.75 + 0.7 * s;
  return 0;
}

/**
 * Evaluates all 8 target servo angles + body pose for any of the 10 supported commands.
 * Single shared kinematics function for 3D simulation preview and hardware pose generation.
 */
export function evaluateMovement(
  command: MovementCommand,
  phase: number,
  speed: number,
  gait: GaitMode,
  cfg: RobotConfig,
  currentHoldAngles?: JointAngleMap,
): GaitEvaluation {
  const dims = cfg.dimensions;
  const jMap = getJointConfigMap(cfg);
  const standHip = dims.standHipDeg;
  const standKnee = dims.standKneeDeg;
  const baseZ = dims.neutralFootOffsetZ;
  const baseY = -dims.neutralBodyHeight;
  const speedNorm = clampRange(speed / 100, 0.15, 1.0);

  const footTargets: Record<LegId, { dz: number; dy: number; isStance: boolean }> = {
    front_left: { dz: baseZ, dy: baseY, isStance: true },
    front_right: { dz: baseZ, dy: baseY, isStance: true },
    rear_left: { dz: baseZ, dy: baseY, isStance: true },
    rear_right: { dz: baseZ, dy: baseY, isStance: true },
  };

  let extraShiftZ = 0;
  let yawHintRad = 0;

  if (command === 'stop' && currentHoldAngles) {
    return {
      angles: { ...currentHoldAngles },
      pose: computeBodyPoseFromAngles(currentHoldAngles, cfg),
    };
  }

  switch (command) {
    case 'stand':
    case 'stop': {
      // Exact neutral stand pose (matches dog main body* CAD stance)
      break;
    }

    case 'crouch': {
      const crouchY = -Math.max(0.76, dims.neutralBodyHeight * 0.68);
      for (const leg of ['front_left', 'front_right', 'rear_left', 'rear_right'] as LegId[]) {
        footTargets[leg] = { dz: baseZ + 0.06, dy: crouchY, isStance: true };
      }
      extraShiftZ = 0.04;
      break;
    }

    case 'sit': {
      const frontTallY = -Math.min(dims.thighLength + dims.shinLength - 0.12, dims.neutralBodyHeight * 1.06);
      const rearFoldY = -Math.max(0.70, dims.neutralBodyHeight * 0.56);
      footTargets.front_left = { dz: baseZ + 0.12, dy: frontTallY, isStance: true };
      footTargets.front_right = { dz: baseZ + 0.12, dy: frontTallY, isStance: true };
      footTargets.rear_left = { dz: baseZ + 0.18, dy: rearFoldY, isStance: true };
      footTargets.rear_right = { dz: baseZ + 0.18, dy: rearFoldY, isStance: true };
      extraShiftZ = -0.06;
      break;
    }

    case 'forward':
    case 'backward': {
      const params = getGaitParameters(gait);
      const dir = command === 'forward' ? 1 : -1;
      const strideHalf = params.baseStride * (0.45 + 0.72 * speedNorm) * dir;
      const lift = params.baseLift * (0.55 + 0.5 * speedNorm);
      for (const leg of ['front_left', 'front_right', 'rear_left', 'rear_right'] as LegId[]) {
        footTargets[leg] = sampleGaitFoot(
          phase + params.offsets[leg],
          strideHalf,
          lift,
          params.dutyFactor,
          baseZ,
          baseY,
        );
      }
      extraShiftZ = Math.sin(phase * Math.PI * 4) * 0.025 * speedNorm * dir;
      break;
    }

    case 'turn_left':
    case 'turn_right': {
      // Physical 8-servo differential skid-turn (no hip ab/ad servos)
      const params = getGaitParameters('trot');
      const turnDir = command === 'turn_left' ? 1 : -1;
      const strideMag = params.baseStride * 0.78 * (0.45 + 0.7 * speedNorm);
      const lift = params.baseLift * 0.85;
      for (const leg of ['front_left', 'front_right', 'rear_left', 'rear_right'] as LegId[]) {
        const isLeft = leg === 'front_left' || leg === 'rear_left';
        const legDir = isLeft ? -turnDir : turnDir;
        footTargets[leg] = sampleGaitFoot(
          phase + params.offsets[leg],
          strideMag * legDir,
          lift,
          params.dutyFactor,
          baseZ,
          baseY,
        );
      }
      yawHintRad = Math.sin(phase * Math.PI * 2) * 0.04 * turnDir;
      break;
    }

    case 'wave': {
      // Balance back on rear legs + front-right, lift & wave front-left leg
      const rearY = -Math.max(0.92, dims.neutralBodyHeight * 0.76);
      const frontSupportY = -dims.neutralBodyHeight * 1.02;
      footTargets.rear_left = { dz: baseZ + 0.08, dy: rearY, isStance: true };
      footTargets.rear_right = { dz: baseZ + 0.08, dy: rearY, isStance: true };
      footTargets.front_right = { dz: baseZ + 0.08, dy: frontSupportY, isStance: true };

      const waveSwing = Math.sin(phase * Math.PI * 2);
      footTargets.front_left = {
        dz: 0.72 + waveSwing * 0.22,
        dy: -0.58 + Math.abs(waveSwing) * 0.14,
        isStance: false,
      };
      extraShiftZ = -0.08;
      break;
    }

    case 'dance': {
      // Rhythmic bounce + alternating pitch bow + gentle heel taps
      const t = phase * Math.PI * 2;
      const bounce = Math.sin(t * 2) * 0.16;
      const bow = Math.sin(t) * 0.22;
      const tapL = Math.max(0, Math.sin(t * 2)) * 0.18;
      const tapR = Math.max(0, Math.sin(t * 2 + Math.PI)) * 0.18;

      const frontBase = clampRange(baseY + bounce - bow, -1.48, -0.78);
      const rearBase = clampRange(baseY + bounce + bow, -1.48, -0.78);

      footTargets.front_left = { dz: baseZ + Math.sin(t) * 0.16, dy: frontBase + tapL, isStance: tapL < 0.04 };
      footTargets.front_right = { dz: baseZ - Math.sin(t) * 0.16, dy: frontBase + tapR, isStance: tapR < 0.04 };
      footTargets.rear_left = { dz: baseZ - Math.sin(t) * 0.10, dy: rearBase, isStance: true };
      footTargets.rear_right = { dz: baseZ + Math.sin(t) * 0.10, dy: rearBase, isStance: true };
      extraShiftZ = Math.sin(t) * 0.06;
      break;
    }
  }

  const angles = {} as JointAngleMap;
  const footContact = {} as Record<LegId, boolean>;

  for (const item of LEG_PAIRS) {
    const target = footTargets[item.leg];
    const ik = solveLegIK(target.dz, target.dy, dims);
    angles[item.hipId] = logicalToServoAngle(ik.hipWorldDeg, standHip, jMap[item.hipId]);
    angles[item.kneeId] = logicalToServoAngle(ik.kneeRelDeg, standKnee, jMap[item.kneeId]);
    footContact[item.leg] = target.isStance;
  }

  const pose = computeBodyPoseFromAngles(angles, cfg, footContact);
  pose.shiftZ = extraShiftZ;
  pose.yawHintRad = yawHintRad;

  return { angles, pose };
}

function clampUnit(n: number): number {
  return Math.max(-1, Math.min(1, n));
}

function clampRange(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

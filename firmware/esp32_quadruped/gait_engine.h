#pragma once
#include <math.h>
#include "robot_config.h"

// ============================================================================
// Non-blocking 2-DOF Inverse Kinematics & 8-Servo Gait Scheduler
// Matches src/lib/kinematics.ts mathematically (elbow-back 8-servo quadruped)
// ============================================================================

inline float clampUnitF(float n) {
  if (n < -1.0f) return -1.0f;
  if (n >  1.0f) return  1.0f;
  return n;
}

inline float clampRangeF(float n, float lo, float hi) {
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

inline void solveLegIK(float dz, float dy, float& hipWorldDeg, float& kneeRelDeg) {
  const float L1 = fmaxf(0.2f, DIMS.thighLength);
  const float L2 = fmaxf(0.2f, DIMS.shinLength);
  const float minReach = fabsf(L1 - L2) + 0.04f;
  const float maxReach = L1 + L2 - 0.04f;

  float d = sqrtf(dz * dz + dy * dy);
  d = clampRangeF(d, minReach, maxReach);

  float phi = atan2f(-dz, -dy);
  float cosBeta = clampUnitF((L1 * L1 + d * d - L2 * L2) / (2.0f * L1 * d));
  float beta = acosf(cosBeta);
  float hipRad = phi + beta;

  float cosGamma = clampUnitF((L1 * L1 + L2 * L2 - d * d) / (2.0f * L1 * L2));
  float gamma = acosf(cosGamma);
  float kneeRelRad = -((float)M_PI - gamma);

  hipWorldDeg = hipRad * 57.2957795f;
  kneeRelDeg = kneeRelRad * 57.2957795f;
}

inline float logicalToServo(float logicalDeg, float standLogicalDeg, const JointDef& j) {
  float delta = logicalDeg - standLogicalDeg;
  float raw = j.neutralAngle + j.calibrationOffset + (float)j.direction * delta;
  return clampAngle(j, raw);
}

inline void sampleGaitFoot(
  float phase,
  float strideHalf,
  float liftHeight,
  float dutyFactor,
  float baseZ,
  float baseY,
  float& outZ,
  float& outY
) {
  float p = fmodf(fmodf(phase, 1.0f) + 1.0f, 1.0f);
  if (p < dutyFactor) {
    float s = p / dutyFactor;
    outZ = baseZ + strideHalf * (1.0f - 2.0f * s);
    outY = baseY;
  } else {
    float s = (p - dutyFactor) / (1.0f - dutyFactor);
    float swingX = -cosf((float)M_PI * s);
    float lift = sinf((float)M_PI * s);
    float smoothLift = lift * lift * (3.0f - 2.0f * lift);
    outZ = baseZ + strideHalf * swingX;
    outY = baseY + liftHeight * smoothLift;
  }
}

inline float getCycleFrequencyHz(const String& cmd, const String& gait, float speedPct) {
  float s = clampRangeF(speedPct / 100.0f, 0.12f, 1.0f);
  if (cmd == "forward" || cmd == "backward" || cmd == "turn_left" || cmd == "turn_right") {
    float base = 1.25f;
    if (gait == "crawl") base = 0.52f;
    else if (gait == "walk") base = 0.85f;
    return base * (0.45f + 0.95f * s);
  }
  if (cmd == "wave")  return 0.9f + 0.6f * s;
  if (cmd == "dance") return 0.75f + 0.7f * s;
  return 0.0f;
}

inline void evaluateGait(
  const String& cmd,
  const String& gait,
  float phase,
  float speedPct,
  float outAngles[NUM_JOINTS]
) {
  float baseZ = DIMS.neutralFootOffsetZ;
  float baseY = -DIMS.neutralBodyHeight;
  float speedNorm = clampRangeF(speedPct / 100.0f, 0.15f, 1.0f);

  float fz[4] = { baseZ, baseZ, baseZ, baseZ }; // FL, FR, RL, RR
  float fy[4] = { baseY, baseY, baseY, baseY };

  if (cmd == "crouch") {
    float cy = -fmaxf(0.76f, DIMS.neutralBodyHeight * 0.68f);
    for (int i = 0; i < 4; i++) { fz[i] = baseZ + 0.06f; fy[i] = cy; }
  } else if (cmd == "sit") {
    float frontY = -fminf(DIMS.thighLength + DIMS.shinLength - 0.12f, DIMS.neutralBodyHeight * 1.06f);
    float rearY  = -fmaxf(0.70f, DIMS.neutralBodyHeight * 0.56f);
    fz[0] = baseZ + 0.12f; fy[0] = frontY;
    fz[1] = baseZ + 0.12f; fy[1] = frontY;
    fz[2] = baseZ + 0.18f; fy[2] = rearY;
    fz[3] = baseZ + 0.18f; fy[3] = rearY;
  } else if (cmd == "forward" || cmd == "backward") {
    float duty = 0.54f, baseStride = 0.34f, baseLift = 0.25f;
    float off[4] = { 0.0f, 0.5f, 0.5f, 0.0f }; // trot
    if (gait == "crawl") {
      duty = 0.78f; baseStride = 0.24f; baseLift = 0.16f;
      off[0] = 0.0f; off[1] = 0.5f; off[2] = 0.75f; off[3] = 0.25f;
    } else if (gait == "walk") {
      duty = 0.68f; baseStride = 0.30f; baseLift = 0.22f;
      off[0] = 0.0f; off[1] = 0.25f; off[2] = 0.75f; off[3] = 0.5f;
    }
    float dir = (cmd == "forward") ? 1.0f : -1.0f;
    float stride = baseStride * (0.45f + 0.72f * speedNorm) * dir;
    float lift = baseLift * (0.55f + 0.5f * speedNorm);
    for (int i = 0; i < 4; i++) {
      sampleGaitFoot(phase + off[i], stride, lift, duty, baseZ, baseY, fz[i], fy[i]);
    }
  } else if (cmd == "turn_left" || cmd == "turn_right") {
    float off[4] = { 0.0f, 0.5f, 0.5f, 0.0f };
    float turnDir = (cmd == "turn_left") ? 1.0f : -1.0f;
    float strideMag = 0.34f * 0.78f * (0.45f + 0.7f * speedNorm);
    float lift = 0.25f * 0.85f;
    for (int i = 0; i < 4; i++) {
      bool isLeft = (i == 0 || i == 2);
      float legDir = isLeft ? -turnDir : turnDir;
      sampleGaitFoot(phase + off[i], strideMag * legDir, lift, 0.54f, baseZ, baseY, fz[i], fy[i]);
    }
  } else if (cmd == "wave") {
    float rearY = -fmaxf(0.92f, DIMS.neutralBodyHeight * 0.76f);
    fz[2] = baseZ + 0.08f; fy[2] = rearY;
    fz[3] = baseZ + 0.08f; fy[3] = rearY;
    fz[1] = baseZ + 0.08f; fy[1] = -DIMS.neutralBodyHeight * 1.02f;
    float waveSwing = sinf(phase * 6.2831853f);
    fz[0] = 0.72f + waveSwing * 0.22f;
    fy[0] = -0.58f + fabsf(waveSwing) * 0.14f;
  } else if (cmd == "dance") {
    float t = phase * 6.2831853f;
    float bounce = sinf(t * 2.0f) * 0.16f;
    float bow = sinf(t) * 0.22f;
    float tapL = fmaxf(0.0f, sinf(t * 2.0f)) * 0.18f;
    float tapR = fmaxf(0.0f, sinf(t * 2.0f + (float)M_PI)) * 0.18f;
    float fb = clampRangeF(baseY + bounce - bow, -1.48f, -0.78f);
    float rb = clampRangeF(baseY + bounce + bow, -1.48f, -0.78f);
    fz[0] = baseZ + sinf(t) * 0.16f; fy[0] = fb + tapL;
    fz[1] = baseZ - sinf(t) * 0.16f; fy[1] = fb + tapR;
    fz[2] = baseZ - sinf(t) * 0.10f; fy[2] = rb;
    fz[3] = baseZ + sinf(t) * 0.10f; fy[3] = rb;
  }

  for (int leg = 0; leg < 4; leg++) {
    float hipL = 0.0f, kneeL = 0.0f;
    solveLegIK(fz[leg], fy[leg], hipL, kneeL);
    outAngles[leg * 2]     = logicalToServo(hipL, DIMS.standHipDeg, JOINTS[leg * 2]);
    outAngles[leg * 2 + 1] = logicalToServo(kneeL, DIMS.standKneeDeg, JOINTS[leg * 2 + 1]);
  }
}

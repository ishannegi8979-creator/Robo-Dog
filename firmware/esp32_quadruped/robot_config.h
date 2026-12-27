#pragma once

// ============================================================================
// Shared 8-Servo Joint Configuration (Mirrors shared/robot-config.json)
// ============================================================================

struct JointDef {
  const char* id;
  uint8_t pcaChannel;
  uint8_t gpioPin;
  float neutralAngle;
  float minAngle;
  float maxAngle;
  int8_t direction;          // +1 or -1
  float calibrationOffset;
};

static const uint8_t NUM_JOINTS = 8;

static JointDef JOINTS[NUM_JOINTS] = {
  { "front_left_hip",   0, 13, 90.0f, 25.0f, 155.0f,  1, 0.0f },
  { "front_left_knee",  1, 12, 90.0f, 20.0f, 160.0f,  1, 0.0f },
  { "front_right_hip",  2, 14, 90.0f, 25.0f, 155.0f, -1, 0.0f },
  { "front_right_knee", 3, 27, 90.0f, 20.0f, 160.0f, -1, 0.0f },
  { "rear_left_hip",    4, 26, 90.0f, 25.0f, 155.0f,  1, 0.0f },
  { "rear_left_knee",   5, 25, 90.0f, 20.0f, 160.0f,  1, 0.0f },
  { "rear_right_hip",   6, 33, 90.0f, 25.0f, 155.0f, -1, 0.0f },
  { "rear_right_knee",  7, 32, 90.0f, 20.0f, 160.0f, -1, 0.0f }
};

// Configurable link proportions (mirrors shared/robot-config.json -> dimensions)
struct RobotDims {
  float thighLength        = 0.68f;
  float shinLength         = 0.90f;
  float neutralBodyHeight  = 1.32f;
  float neutralFootOffsetZ = -0.18f;
  float standHipDeg        = 45.8f;
  float standKneeDeg       = -65.8f;
};

static RobotDims DIMS;

inline float clampAngle(const JointDef& j, float angle) {
  if (angle < j.minAngle) return j.minAngle;
  if (angle > j.maxAngle) return j.maxAngle;
  return angle;
}

inline int findJointIndex(const char* id) {
  if (!id) return -1;
  for (uint8_t i = 0; i < NUM_JOINTS; i++) {
    if (strcmp(JOINTS[i].id, id) == 0) return i;
  }
  return -1;
}

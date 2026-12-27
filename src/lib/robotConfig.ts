import rawDefaultConfig from '@shared/robot-config.json';
import type {
  JointAngleMap,
  JointConfig,
  JointId,
  RobotConfig,
  RobotDimensions,
} from '@/types/robot';

const STORAGE_KEY = 'kinetic8_robot_config_v1';

export const DEFAULT_ROBOT_CONFIG: RobotConfig = rawDefaultConfig as RobotConfig;

export function cloneRobotConfig(cfg: RobotConfig): RobotConfig {
  return {
    ...cfg,
    dimensions: { ...cfg.dimensions },
    safety: { ...cfg.safety },
    joints: cfg.joints.map((j) => ({ ...j })),
  };
}

export function loadRobotConfig(): RobotConfig {
  const base = cloneRobotConfig(DEFAULT_ROBOT_CONFIG);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<RobotConfig>;
    if (!parsed || typeof parsed !== 'object') return base;

    if (parsed.dimensions && typeof parsed.dimensions === 'object') {
      base.dimensions = sanitizeDimensions(parsed.dimensions, base.dimensions);
    }

    if (parsed.safety && typeof parsed.safety === 'object') {
      base.safety = {
        ...base.safety,
        ...parsed.safety,
        commandTimeoutMs: clampNum(
          parsed.safety.commandTimeoutMs,
          300,
          10000,
          base.safety.commandTimeoutMs,
        ),
        heartbeatIntervalMs: clampNum(
          parsed.safety.heartbeatIntervalMs,
          200,
          5000,
          base.safety.heartbeatIntervalMs,
        ),
        wsConnectTimeoutMs: clampNum(
          parsed.safety.wsConnectTimeoutMs,
          1500,
          20000,
          base.safety.wsConnectTimeoutMs,
        ),
        maxCommandsPerSecond: clampNum(
          parsed.safety.maxCommandsPerSecond,
          5,
          60,
          base.safety.maxCommandsPerSecond,
        ),
      };
    }

    if (Array.isArray(parsed.joints)) {
      base.joints = base.joints.map((defaultJoint) => {
        const override = parsed.joints?.find((j) => j.id === defaultJoint.id);
        if (!override) return defaultJoint;
        const minAngle = clampNum(override.minAngle, 0, 175, defaultJoint.minAngle);
        const maxAngle = clampNum(
          override.maxAngle,
          minAngle + 5,
          180,
          defaultJoint.maxAngle,
        );
        const neutralAngle = clampNum(
          override.neutralAngle,
          minAngle,
          maxAngle,
          defaultJoint.neutralAngle,
        );
        return {
          ...defaultJoint,
          pcaChannel: Math.round(clampNum(override.pcaChannel, 0, 15, defaultJoint.pcaChannel)),
          gpioPin: Math.round(clampNum(override.gpioPin, 0, 39, defaultJoint.gpioPin)),
          minAngle,
          maxAngle,
          neutralAngle,
          direction: override.direction === -1 ? -1 : 1,
          calibrationOffset: clampNum(
            override.calibrationOffset,
            -35,
            35,
            defaultJoint.calibrationOffset,
          ),
        };
      });
    }

    return base;
  } catch {
    return base;
  }
}

export function saveRobotConfig(cfg: RobotConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearRobotConfig(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function sanitizeDimensions(
  partial: Partial<RobotDimensions>,
  fallback: RobotDimensions,
): RobotDimensions {
  return {
    unit: typeof partial.unit === 'string' ? partial.unit : fallback.unit,
    bodyLength: clampNum(partial.bodyLength, 1.0, 3.0, fallback.bodyLength),
    bodyWidth: clampNum(partial.bodyWidth, 0.5, 1.8, fallback.bodyWidth),
    bodyHeight: clampNum(partial.bodyHeight, 0.3, 1.1, fallback.bodyHeight),
    hipSpacingX: clampNum(partial.hipSpacingX, 0.7, 2.2, fallback.hipSpacingX),
    hipSpacingZ: clampNum(partial.hipSpacingZ, 1.1, 3.0, fallback.hipSpacingZ),
    thighLength: clampNum(partial.thighLength, 0.35, 1.35, fallback.thighLength),
    shinLength: clampNum(partial.shinLength, 0.45, 1.5, fallback.shinLength),
    footRadius: clampNum(partial.footRadius, 0.06, 0.25, fallback.footRadius),
    footWidth: clampNum(partial.footWidth, 0.08, 0.32, fallback.footWidth),
    neutralBodyHeight: clampNum(
      partial.neutralBodyHeight,
      0.7,
      2.0,
      fallback.neutralBodyHeight,
    ),
    neutralFootOffsetZ: clampNum(
      partial.neutralFootOffsetZ,
      -0.75,
      0.45,
      fallback.neutralFootOffsetZ,
    ),
    standHipDeg: clampNum(partial.standHipDeg, 5, 80, fallback.standHipDeg),
    standKneeDeg: clampNum(partial.standKneeDeg, -140, -10, fallback.standKneeDeg),
  };
}

export function getNeutralAngleMap(cfg: RobotConfig): JointAngleMap {
  const map = {} as JointAngleMap;
  for (const joint of cfg.joints) {
    map[joint.id] = clampJointAngle(joint, joint.neutralAngle + joint.calibrationOffset);
  }
  return map;
}

export function getJointConfigMap(cfg: RobotConfig): Record<JointId, JointConfig> {
  const map = {} as Record<JointId, JointConfig>;
  for (const joint of cfg.joints) {
    map[joint.id] = joint;
  }
  return map;
}

export function clampJointAngle(joint: JointConfig, angle: number): number {
  if (!Number.isFinite(angle)) return joint.neutralAngle;
  const rounded = Math.round(angle * 10) / 10;
  return Math.min(joint.maxAngle, Math.max(joint.minAngle, rounded));
}

export function exportConfigAsJson(cfg: RobotConfig): string {
  return JSON.stringify(cfg, null, 2);
}

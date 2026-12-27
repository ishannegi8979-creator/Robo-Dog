export const JOINT_IDS = [
  'front_left_hip',
  'front_left_knee',
  'front_right_hip',
  'front_right_knee',
  'rear_left_hip',
  'rear_left_knee',
  'rear_right_hip',
  'rear_right_knee',
] as const;

export type JointId = (typeof JOINT_IDS)[number];

export type LegId = 'front_left' | 'front_right' | 'rear_left' | 'rear_right';

export type JointRole = 'hip' | 'knee';

export type MovementCommand =
  | 'forward'
  | 'backward'
  | 'turn_left'
  | 'turn_right'
  | 'stand'
  | 'sit'
  | 'crouch'
  | 'wave'
  | 'dance'
  | 'stop';

export type GaitMode = 'trot' | 'walk' | 'crawl';

export type OperatingMode = 'simulation' | 'hardware';

export type JointAngleMap = Record<JointId, number>;

export interface JointConfig {
  id: JointId;
  label: string;
  shortLabel: string;
  leg: LegId;
  role: JointRole;
  servoIndex: number;
  pcaChannel: number;
  gpioPin: number;
  neutralAngle: number;
  minAngle: number;
  maxAngle: number;
  direction: 1 | -1;
  calibrationOffset: number;
  maxSpeedDegPerSec: number;
  description: string;
}

export interface RobotDimensions {
  unit: string;
  bodyLength: number;
  bodyWidth: number;
  bodyHeight: number;
  hipSpacingX: number;
  hipSpacingZ: number;
  thighLength: number;
  shinLength: number;
  footRadius: number;
  footWidth: number;
  neutralBodyHeight: number;
  neutralFootOffsetZ: number;
  standHipDeg: number;
  standKneeDeg: number;
}

export interface SafetyConfig {
  commandTimeoutMs: number;
  heartbeatIntervalMs: number;
  wsConnectTimeoutMs: number;
  reconnectBackoffBaseMs: number;
  reconnectMaxBackoffMs: number;
  maxCommandsPerSecond: number;
  autoStopOnBlur: boolean;
  autoStopOnDisconnect: boolean;
}

export interface RobotConfig {
  schemaVersion: string;
  robotName: string;
  architecture: '8-servo-quadruped';
  geometrySource: string;
  geometryNote: string;
  protocolVersion: string;
  defaultWsUrl: string;
  dimensions: RobotDimensions;
  joints: JointConfig[];
  safety: SafetyConfig;
}

// Client -> ESP32 messages
export type ClientMessage =
  | {
      type: 'auth';
      token: string;
      seq?: number;
    }
  | {
      type: 'movement';
      command: MovementCommand;
      speed: number;
      gait?: GaitMode;
      seq?: number;
    }
  | {
      type: 'servo';
      joint: JointId;
      angle: number;
      seq?: number;
    }
  | {
      type: 'pose';
      angles: Partial<JointAngleMap>;
      durationMs?: number;
      seq?: number;
    }
  | {
      type: 'calibration';
      joint: JointId;
      neutralAngle: number;
      minAngle: number;
      maxAngle: number;
      direction: 1 | -1;
      calibrationOffset: number;
      seq?: number;
    }
  | {
      type: 'emergency_stop';
      releaseTorque?: boolean;
      seq?: number;
    }
  | {
      type: 'reset_estop';
      seq?: number;
    }
  | {
      type: 'ping';
      timestamp: number;
      seq?: number;
    };

// ESP32 -> Client messages
export interface TelemetryPayload {
  type: 'telemetry';
  source: 'esp32';
  uptimeMs: number;
  wifiRssi: number | null;
  batteryVoltage: number | null;
  batteryPercent: number | null;
  freeHeapBytes: number | null;
  currentMovement: MovementCommand;
  gait: GaitMode;
  speed: number;
  estopActive: boolean;
  physicalEstopTriggered: boolean;
  servoDriverReady: boolean;
  servoDriverType: 'pca9685' | 'gpio' | 'unknown';
  feedbackAvailable: boolean;
  commandedAngles: Partial<JointAngleMap>;
  measuredAngles?: Partial<JointAngleMap> | null;
  temperatureC?: number | null;
  seq?: number;
}

export interface AckPayload {
  type: 'ack';
  forType: string;
  seq?: number;
  joint?: JointId;
  command?: MovementCommand;
  angle?: number;
  applied?: boolean;
  message?: string;
}

export interface ErrorPayload {
  type: 'error';
  code: string;
  message: string;
  seq?: number;
  forType?: string;
}

export interface PongPayload {
  type: 'pong';
  timestamp: number;
  serverTimeMs: number;
  seq?: number;
}

export interface AuthResultPayload {
  type: 'auth_result';
  authenticated: boolean;
  authRequired: boolean;
  message?: string;
}

export type ServerMessage =
  | TelemetryPayload
  | AckPayload
  | ErrorPayload
  | PongPayload
  | AuthResultPayload;

export type CommandLogStatus =
  | 'simulated'
  | 'queued'
  | 'sent'
  | 'acknowledged'
  | 'rejected'
  | 'error'
  | 'timeout';

export interface CommandLogEntry {
  id: string;
  timestamp: number;
  mode: OperatingMode;
  type: string;
  summary: string;
  payload: unknown;
  status: CommandLogStatus;
  seq?: number;
  latencyMs?: number;
  responseMessage?: string;
}

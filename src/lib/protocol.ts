import {
  JOINT_IDS,
  type ClientMessage,
  type GaitMode,
  type JointAngleMap,
  type JointId,
  type MovementCommand,
  type RobotConfig,
  type ServerMessage,
} from '@/types/robot';
import { clampJointAngle, getJointConfigMap } from './robotConfig';

const VALID_MOVEMENTS: Set<string> = new Set([
  'forward',
  'backward',
  'turn_left',
  'turn_right',
  'stand',
  'sit',
  'crouch',
  'wave',
  'dance',
  'stop',
]);

const VALID_GAITS: Set<string> = new Set(['trot', 'walk', 'crawl']);
const VALID_JOINTS: Set<string> = new Set(JOINT_IDS);

export function isValidJointId(id: string): id is JointId {
  return VALID_JOINTS.has(id);
}

export function isValidMovementCommand(cmd: string): cmd is MovementCommand {
  return VALID_MOVEMENTS.has(cmd);
}

export function isValidGait(gait: string): gait is GaitMode {
  return VALID_GAITS.has(gait);
}

export function validateWsUrl(url: string): { valid: boolean; error?: string; mixedContentRisk?: boolean } {
  const trimmed = url.trim();
  if (!trimmed) {
    return { valid: false, error: 'WebSocket endpoint is required.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      return { valid: false, error: 'URL must start with ws:// or wss://.' };
    }
    const isHttpsPage = typeof window !== 'undefined' && window.location.protocol === 'https:';
    const mixedContentRisk = isHttpsPage && parsed.protocol === 'ws:';
    return { valid: true, mixedContentRisk };
  } catch {
    return { valid: false, error: 'Enter a valid WebSocket URL (e.g., ws://192.168.4.1/ws).' };
  }
}

export function buildMovementMessage(
  command: MovementCommand,
  speed: number,
  gait: GaitMode,
  seq: number,
): ClientMessage {
  const safeSpeed = Math.round(Math.min(100, Math.max(0, Number.isFinite(speed) ? speed : 50)));
  return {
    type: 'movement',
    command: isValidMovementCommand(command) ? command : 'stop',
    speed: safeSpeed,
    gait: isValidGait(gait) ? gait : 'trot',
    seq,
  };
}

export function buildServoMessage(
  joint: JointId,
  angle: number,
  cfg: RobotConfig,
  seq: number,
): ClientMessage {
  const jMap = getJointConfigMap(cfg);
  const jointCfg = jMap[joint];
  const safeAngle = clampJointAngle(jointCfg, angle);
  return {
    type: 'servo',
    joint,
    angle: safeAngle,
    seq,
  };
}

export function buildPoseMessage(
  angles: Partial<JointAngleMap>,
  cfg: RobotConfig,
  seq: number,
  durationMs = 200,
): ClientMessage {
  const jMap = getJointConfigMap(cfg);
  const safeAngles: Partial<JointAngleMap> = {};
  for (const id of JOINT_IDS) {
    const val = angles[id];
    if (typeof val === 'number' && Number.isFinite(val)) {
      safeAngles[id] = clampJointAngle(jMap[id], val);
    }
  }
  return {
    type: 'pose',
    angles: safeAngles,
    durationMs: Math.round(Math.min(5000, Math.max(40, durationMs))),
    seq,
  };
}

export function buildEStopMessage(seq: number, releaseTorque = false): ClientMessage {
  return {
    type: 'emergency_stop',
    releaseTorque,
    seq,
  };
}

export function parseServerMessage(raw: string): { ok: true; data: ServerMessage } | { ok: false; error: string } {
  if (typeof raw !== 'string' || raw.length > 16384) {
    return { ok: false, error: 'Payload empty or exceeds 16KB safety limit.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Invalid JSON frame from ESP32.' };
  }
  if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) {
    return { ok: false, error: 'Message missing required "type" field.' };
  }

  const msg = parsed as Record<string, unknown>;
  switch (msg.type) {
    case 'telemetry': {
      return {
        ok: true,
        data: {
          type: 'telemetry',
          source: 'esp32',
          uptimeMs: typeof msg.uptimeMs === 'number' ? msg.uptimeMs : 0,
          wifiRssi: typeof msg.wifiRssi === 'number' ? msg.wifiRssi : null,
          batteryVoltage: typeof msg.batteryVoltage === 'number' ? msg.batteryVoltage : null,
          batteryPercent: typeof msg.batteryPercent === 'number' ? msg.batteryPercent : null,
          freeHeapBytes: typeof msg.freeHeapBytes === 'number' ? msg.freeHeapBytes : null,
          currentMovement:
            typeof msg.currentMovement === 'string' && isValidMovementCommand(msg.currentMovement)
              ? msg.currentMovement
              : 'stop',
          gait:
            typeof msg.gait === 'string' && isValidGait(msg.gait) ? msg.gait : 'trot',
          speed: typeof msg.speed === 'number' ? Math.min(100, Math.max(0, msg.speed)) : 0,
          estopActive: Boolean(msg.estopActive),
          physicalEstopTriggered: Boolean(msg.physicalEstopTriggered),
          servoDriverReady: Boolean(msg.servoDriverReady),
          servoDriverType:
            msg.servoDriverType === 'pca9685' || msg.servoDriverType === 'gpio'
              ? msg.servoDriverType
              : 'unknown',
          feedbackAvailable: Boolean(msg.feedbackAvailable),
          commandedAngles:
            msg.commandedAngles && typeof msg.commandedAngles === 'object'
              ? (msg.commandedAngles as Partial<JointAngleMap>)
              : {},
          measuredAngles:
            msg.measuredAngles && typeof msg.measuredAngles === 'object'
              ? (msg.measuredAngles as Partial<JointAngleMap>)
              : null,
          temperatureC: typeof msg.temperatureC === 'number' ? msg.temperatureC : null,
          seq: typeof msg.seq === 'number' ? msg.seq : undefined,
        },
      };
    }

    case 'ack': {
      return {
        ok: true,
        data: {
          type: 'ack',
          forType: typeof msg.forType === 'string' ? msg.forType : 'unknown',
          seq: typeof msg.seq === 'number' ? msg.seq : undefined,
          joint:
            typeof msg.joint === 'string' && isValidJointId(msg.joint) ? msg.joint : undefined,
          command:
            typeof msg.command === 'string' && isValidMovementCommand(msg.command)
              ? msg.command
              : undefined,
          angle: typeof msg.angle === 'number' ? msg.angle : undefined,
          applied: typeof msg.applied === 'boolean' ? msg.applied : true,
          message: typeof msg.message === 'string' ? msg.message : undefined,
        },
      };
    }

    case 'error': {
      return {
        ok: true,
        data: {
          type: 'error',
          code: typeof msg.code === 'string' ? msg.code : 'UNKNOWN',
          message: typeof msg.message === 'string' ? msg.message : 'ESP32 reported an error.',
          seq: typeof msg.seq === 'number' ? msg.seq : undefined,
          forType: typeof msg.forType === 'string' ? msg.forType : undefined,
        },
      };
    }

    case 'pong': {
      return {
        ok: true,
        data: {
          type: 'pong',
          timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
          serverTimeMs: typeof msg.serverTimeMs === 'number' ? msg.serverTimeMs : 0,
          seq: typeof msg.seq === 'number' ? msg.seq : undefined,
        },
      };
    }

    case 'auth_result': {
      return {
        ok: true,
        data: {
          type: 'auth_result',
          authenticated: Boolean(msg.authenticated),
          authRequired: Boolean(msg.authRequired),
          message: typeof msg.message === 'string' ? msg.message : undefined,
        },
      };
    }

    default:
      return { ok: false, error: `Unsupported message type: ${String(msg.type)}` };
  }
}

export function formatPacketExample(msg: ClientMessage): string {
  return JSON.stringify(msg, null, 2);
}

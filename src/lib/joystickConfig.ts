export type JoystickCurve = 'linear' | 'expo';

export interface JoystickCalibration {
  deadzonePct: number; // 10..45
  curve: JoystickCurve;
  proportionalSpeed: boolean;
  invertX: boolean;
  invertY: boolean;
  centerBiasX: number; // -0.2..0.2
  centerBiasY: number; // -0.2..0.2
}

const STORAGE_KEY = 'kinetic8_joystick_calib_v1';

export const DEFAULT_JOYSTICK_CALIBRATION: JoystickCalibration = {
  deadzonePct: 20,
  curve: 'expo',
  proportionalSpeed: true,
  invertX: false,
  invertY: false,
  centerBiasX: 0,
  centerBiasY: 0,
};

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function loadJoystickCalibration(): JoystickCalibration {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_JOYSTICK_CALIBRATION };
    const p = JSON.parse(raw) as Partial<JoystickCalibration>;
    return {
      deadzonePct:
        typeof p.deadzonePct === 'number' && Number.isFinite(p.deadzonePct)
          ? clamp(p.deadzonePct, 10, 45)
          : DEFAULT_JOYSTICK_CALIBRATION.deadzonePct,
      curve: p.curve === 'linear' || p.curve === 'expo' ? p.curve : 'expo',
      proportionalSpeed:
        typeof p.proportionalSpeed === 'boolean'
          ? p.proportionalSpeed
          : DEFAULT_JOYSTICK_CALIBRATION.proportionalSpeed,
      invertX: typeof p.invertX === 'boolean' ? p.invertX : false,
      invertY: typeof p.invertY === 'boolean' ? p.invertY : false,
      centerBiasX:
        typeof p.centerBiasX === 'number' && Number.isFinite(p.centerBiasX)
          ? clamp(p.centerBiasX, -0.2, 0.2)
          : 0,
      centerBiasY:
        typeof p.centerBiasY === 'number' && Number.isFinite(p.centerBiasY)
          ? clamp(p.centerBiasY, -0.2, 0.2)
          : 0,
    };
  } catch {
    return { ...DEFAULT_JOYSTICK_CALIBRATION };
  }
}

export function saveJoystickCalibration(cfg: JoystickCalibration): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

/**
 * Applies deadzone remapping, axis inversion, center trim, and precision curve
 * to normalized raw stick coordinates in [-1, 1].
 */
export function evaluateJoystickVector(
  rawNx: number,
  rawNy: number,
  sensitivityPct: number,
  cal: JoystickCalibration,
): {
  x: number;
  y: number;
  rawMag: number;
  effectiveMag: number;
  sector: 'forward' | 'backward' | 'turn_left' | 'turn_right' | null;
} {
  const sensScale = 0.7 + (clamp(sensitivityPct, 20, 100) / 100) * 0.45;
  let x = (rawNx - cal.centerBiasX) * (cal.invertX ? -1 : 1) * sensScale;
  let y = (rawNy - cal.centerBiasY) * (cal.invertY ? -1 : 1) * sensScale;

  const mag = Math.hypot(x, y);
  if (mag > 1) {
    x /= mag;
    y /= mag;
  }

  const dead = clamp(cal.deadzonePct / 100, 0.1, 0.45);
  const clampedMag = Math.min(1, mag);

  if (clampedMag < dead) {
    return { x, y, rawMag: clampedMag, effectiveMag: 0, sector: null };
  }

  // Smoothly remap [dead, 1] -> [0, 1] so motion starts gently instead of jumping
  const linearOut = (clampedMag - dead) / (1 - dead);
  const effectiveMag =
    cal.curve === 'expo' ? 0.35 * linearOut + 0.65 * Math.pow(linearOut, 2.2) : linearOut;

  let sector: 'forward' | 'backward' | 'turn_left' | 'turn_right';
  if (Math.abs(y) >= Math.abs(x)) {
    sector = y >= 0 ? 'forward' : 'backward';
  } else {
    sector = x < 0 ? 'turn_left' : 'turn_right';
  }

  return { x, y, rawMag: clampedMag, effectiveMag: clamp(effectiveMag, 0, 1), sector };
}

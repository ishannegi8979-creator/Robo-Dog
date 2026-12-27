import { create } from 'zustand';
import {
  JOINT_IDS,
  type CameraPreset,
  type CommandLogEntry,
  type CommandLogStatus,
  type ConnectionState,
  type CustomCadState,
  type GaitMode,
  type JointAngleMap,
  type JointConfig,
  type JointId,
  type JointRuntimeState,
  type MovementCommand,
  type OperatingMode,
  type PageId,
  type RobotConfig,
  type RobotDimensions,
  type TelemetryPayload,
  type TelemetrySample,
  type ToastMessage,
} from '@/types/robot';
import {
  DEFAULT_ROBOT_CONFIG,
  clampJointAngle,
  clearRobotConfig,
  cloneRobotConfig,
  getJointConfigMap,
  getNeutralAngleMap,
  loadRobotConfig,
  saveRobotConfig,
} from '@/lib/robotConfig';
import { computeBodyPoseFromAngles, type SolvedBodyPose } from '@/lib/kinematics';
import { makeId } from '@/lib/utils';

const WS_URL_KEY = 'kinetic8_ws_url_v1';
const AUTO_RECONNECT_KEY = 'kinetic8_auto_reconnect_v1';
const KEYBOARD_ENABLED_KEY = 'kinetic8_keyboard_v1';
const HOLD_TO_MOVE_KEY = 'kinetic8_hold_move_v1';

/**
 * Shared mutable high-frequency pose buffer read directly inside R3F useFrame().
 * Avoids triggering React re-renders at 60 FPS during active gait simulation.
 */
const initialConfig = loadRobotConfig();
const initialAngles = getNeutralAngleMap(initialConfig);
const initialPose = computeBodyPoseFromAngles(initialAngles, initialConfig);

export const liveRobotRef: {
  angles: JointAngleMap;
  targetAngles: JointAngleMap;
  pose: SolvedBodyPose;
  manualOverrideUntil: number;
  gaitPhase: number;
  activeMovement: MovementCommand;
  activeSpeed: number;
  isHoldingMove: boolean;
} = {
  angles: { ...initialAngles },
  targetAngles: { ...initialAngles },
  pose: initialPose,
  manualOverrideUntil: 0,
  gaitPhase: 0,
  activeMovement: 'stand',
  activeSpeed: 55,
  isHoldingMove: false,
};

function makeInitialJointRuntime(angles: JointAngleMap): Record<JointId, JointRuntimeState> {
  const rec = {} as Record<JointId, JointRuntimeState>;
  for (const id of JOINT_IDS) {
    rec[id] = {
      commandedAngle: angles[id],
      confirmedAngle: null,
      lastAckAt: null,
      lastError: null,
      moving: false,
    };
  }
  return rec;
}

function readStoredWsUrl(fallback: string): string {
  try {
    return localStorage.getItem(WS_URL_KEY) || (import.meta.env.VITE_DEFAULT_ESP32_WS_URL as string) || fallback;
  } catch {
    return fallback;
  }
}

function readBool(key: string, fallback: boolean): boolean {
  try {
    const val = localStorage.getItem(key);
    if (val === 'true') return true;
    if (val === 'false') return false;
  } catch {
    // ignore
  }
  return fallback;
}

export interface RobotStoreState {
  // Navigation
  activePage: PageId;
  setActivePage: (page: PageId) => void;

  // Hidden Team-Only 2FA Hardware Access Gate
  teamVerified: boolean;
  teamMember: { id: string; username: string; email: string; role: string } | null;
  teamSessionExpiresAt: number | null;
  teamRemainingRecoveryCodes: number;
  teamModalOpen: boolean;
  setTeamModalOpen: (open: boolean) => void;
  unlockTeamHardware: (session: {
    member: { id: string; username: string; email: string; role: string };
    expiresAt: number;
    remainingRecoveryCodes: number;
  }) => void;
  lockTeamHardware: (silent?: boolean) => void;

  // Mode
  operatingMode: OperatingMode;
  setOperatingMode: (mode: OperatingMode) => void;

  // Robot Config (shared source of truth)
  config: RobotConfig;
  updateJointConfig: (jointId: JointId, patch: Partial<JointConfig>) => void;
  updateDimensions: (patch: Partial<RobotDimensions>) => void;
  updateSafety: (patch: Partial<RobotConfig['safety']>) => void;
  importConfig: (cfg: RobotConfig) => void;
  resetConfigToDefaults: () => void;

  // Live synced joint readout (updated throttled from motion loop or immediately on user edits)
  displayAngles: JointAngleMap;
  jointRuntime: Record<JointId, JointRuntimeState>;
  syncDisplayAngles: (angles: JointAngleMap) => void;
  setJointCommandedAngle: (jointId: JointId, angle: number, fromUserSlider?: boolean) => number;
  setJointConfirmed: (jointId: JointId, angle: number | undefined, message?: string) => void;
  setJointError: (jointId: JointId | undefined, error: string) => void;

  // Movement state
  currentMovement: MovementCommand;
  gait: GaitMode;
  speed: number;
  sensitivity: number;
  holdToMove: boolean;
  keyboardEnabled: boolean;
  estopActive: boolean;
  physicalEstopTriggered: boolean;
  setCurrentMovement: (cmd: MovementCommand) => void;
  setGait: (gait: GaitMode) => void;
  setSpeed: (speed: number) => void;
  setSensitivity: (val: number) => void;
  setHoldToMove: (val: boolean) => void;
  setKeyboardEnabled: (val: boolean) => void;
  setEstopActive: (active: boolean, physical?: boolean) => void;

  // 3D Studio visual state
  selectedJoint: JointId | null;
  highlightedJoint: JointId | null;
  cameraPreset: CameraPreset;
  cameraResetTick: number;
  showGrid: boolean;
  showJointAngles: boolean;
  showCadReference: boolean;
  customCad: CustomCadState;
  setSelectedJoint: (id: JointId | null) => void;
  setHighlightedJoint: (id: JointId | null) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  triggerCameraReset: () => void;
  setShowGrid: (val: boolean) => void;
  setShowJointAngles: (val: boolean) => void;
  setShowCadReference: (val: boolean) => void;
  setCustomCad: (patch: Partial<CustomCadState>) => void;

  // ESP32 WebSocket state
  wsUrl: string;
  authToken: string;
  autoReconnect: boolean;
  connectionState: ConnectionState;
  authRequired: boolean;
  authenticated: boolean;
  lastError: string | null;
  latencyMs: number | null;
  reconnectAttempts: number;
  packetStats: {
    sent: number;
    received: number;
    acked: number;
    errors: number;
    timeouts: number;
  };
  telemetry: TelemetryPayload | null;
  telemetryHistory: TelemetrySample[];
  simStartedAt: number;
  setWsUrl: (url: string) => void;
  setAuthToken: (token: string) => void;
  setAutoReconnect: (val: boolean) => void;
  setConnectionState: (state: ConnectionState, error?: string | null) => void;
  setAuthStatus: (authenticated: boolean, authRequired: boolean) => void;
  setLatencyMs: (ms: number | null) => void;
  incrementReconnectAttempts: () => void;
  resetReconnectAttempts: () => void;
  bumpPacketStat: (key: keyof RobotStoreState['packetStats']) => void;
  ingestTelemetry: (t: TelemetryPayload) => void;
  appendSimTelemetrySample: () => void;

  // Command History
  commandHistory: CommandLogEntry[];
  addCommandLog: (entry: Omit<CommandLogEntry, 'id' | 'timestamp'>) => string;
  updateCommandLogBySeq: (
    seq: number,
    status: CommandLogStatus,
    responseMessage?: string,
    latencyMs?: number,
  ) => void;
  clearCommandHistory: () => void;

  // Toasts
  toasts: ToastMessage[];
  pushToast: (title: string, description?: string, variant?: ToastMessage['variant']) => void;
  dismissToast: (id: string) => void;
}

export const useRobotStore = create<RobotStoreState>((set, get) => ({
  activePage: 'home',
  setActivePage: (activePage) => {
    // Strictly block hidden ESP32 Connection route unless 2-step team verification passed
    if (activePage === 'connection' && !get().teamVerified) {
      set({ activePage: 'home' });
      return;
    }
    set({ activePage });
  },

  teamVerified: false,
  teamMember: null,
  teamSessionExpiresAt: null,
  teamRemainingRecoveryCodes: 0,
  teamModalOpen: false,
  setTeamModalOpen: (teamModalOpen) => set({ teamModalOpen }),
  unlockTeamHardware: (session) => {
    set({
      teamVerified: true,
      teamMember: session.member,
      teamSessionExpiresAt: session.expiresAt,
      teamRemainingRecoveryCodes: session.remainingRecoveryCodes,
      teamModalOpen: false,
    });
    get().pushToast(
      'Hardware Mode Unlocked',
      `2-step verified as ${session.member.username}. Auto-locks after 15 min idle.`,
      'success',
    );
  },
  lockTeamHardware: (silent = false) => {
    set((s) => ({
      teamVerified: false,
      teamMember: null,
      teamSessionExpiresAt: null,
      teamRemainingRecoveryCodes: 0,
      authToken: '',
      operatingMode: 'simulation',
      activePage: s.activePage === 'connection' ? 'home' : s.activePage,
    }));
    if (!silent) {
      get().pushToast(
        'Hardware Mode Locked',
        'Session revoked and returned to public Simulation Mode.',
        'info',
      );
    }
  },

  operatingMode: 'simulation',
  setOperatingMode: (operatingMode) => {
    if (operatingMode === 'hardware' && !get().teamVerified) {
      set({ operatingMode: 'simulation' });
      return;
    }
    set({ operatingMode });
    if (operatingMode === 'simulation') {
      get().pushToast(
        'Simulation Mode active',
        '3D kinematics run locally with zero hardware telemetry.',
        'info',
      );
    } else {
      get().pushToast(
        'Hardware Mode selected',
        'Connect to your ESP32 WebSocket endpoint to send commands to physical servos.',
        'warning',
      );
    }
  },

  config: initialConfig,
  updateJointConfig: (jointId, patch) => {
    const next = cloneRobotConfig(get().config);
    next.joints = next.joints.map((j) => {
      if (j.id !== jointId) return j;
      const merged: JointConfig = { ...j, ...patch };
      merged.minAngle = Math.max(0, Math.min(175, merged.minAngle));
      merged.maxAngle = Math.max(merged.minAngle + 5, Math.min(180, merged.maxAngle));
      merged.neutralAngle = Math.max(merged.minAngle, Math.min(merged.maxAngle, merged.neutralAngle));
      merged.direction = merged.direction === -1 ? -1 : 1;
      merged.calibrationOffset = Math.max(-35, Math.min(35, merged.calibrationOffset));
      return merged;
    });
    saveRobotConfig(next);
    set({ config: next });
    // Re-clamp live target immediately
    const jCfg = getJointConfigMap(next)[jointId];
    const clamped = clampJointAngle(jCfg, liveRobotRef.targetAngles[jointId]);
    liveRobotRef.targetAngles[jointId] = clamped;
    liveRobotRef.angles[jointId] = clamped;
    liveRobotRef.pose = computeBodyPoseFromAngles(liveRobotRef.angles, next);
  },

  updateDimensions: (patch) => {
    const next = cloneRobotConfig(get().config);
    next.dimensions = { ...next.dimensions, ...patch };
    saveRobotConfig(next);
    liveRobotRef.pose = computeBodyPoseFromAngles(liveRobotRef.angles, next);
    set({ config: next });
  },

  updateSafety: (patch) => {
    const next = cloneRobotConfig(get().config);
    next.safety = { ...next.safety, ...patch };
    saveRobotConfig(next);
    set({ config: next });
  },

  importConfig: (cfg) => {
    const cloned = cloneRobotConfig(cfg);
    saveRobotConfig(cloned);
    const neutral = getNeutralAngleMap(cloned);
    liveRobotRef.targetAngles = { ...neutral };
    liveRobotRef.angles = { ...neutral };
    liveRobotRef.pose = computeBodyPoseFromAngles(neutral, cloned);
    set({
      config: cloned,
      displayAngles: { ...neutral },
      jointRuntime: makeInitialJointRuntime(neutral),
    });
  },

  resetConfigToDefaults: () => {
    clearRobotConfig();
    const cloned = cloneRobotConfig(DEFAULT_ROBOT_CONFIG);
    const neutral = getNeutralAngleMap(cloned);
    liveRobotRef.targetAngles = { ...neutral };
    liveRobotRef.angles = { ...neutral };
    liveRobotRef.pose = computeBodyPoseFromAngles(neutral, cloned);
    set({
      config: cloned,
      displayAngles: { ...neutral },
      jointRuntime: makeInitialJointRuntime(neutral),
    });
  },

  displayAngles: { ...initialAngles },
  jointRuntime: makeInitialJointRuntime(initialAngles),

  syncDisplayAngles: (angles) => {
    set((state) => {
      const nextRuntime = { ...state.jointRuntime };
      for (const id of JOINT_IDS) {
        const diff = Math.abs(angles[id] - state.displayAngles[id]);
        nextRuntime[id] = {
          ...nextRuntime[id],
          commandedAngle: angles[id],
          moving: diff > 0.25,
        };
      }
      return {
        displayAngles: { ...angles },
        jointRuntime: nextRuntime,
      };
    });
  },

  setJointCommandedAngle: (jointId, angle, fromUserSlider = false) => {
    const jCfg = getJointConfigMap(get().config)[jointId];
    const safe = clampJointAngle(jCfg, angle);
    liveRobotRef.targetAngles[jointId] = safe;
    if (fromUserSlider) {
      liveRobotRef.angles[jointId] = safe;
      liveRobotRef.manualOverrideUntil = performance.now() + 2000;
      liveRobotRef.pose = computeBodyPoseFromAngles(liveRobotRef.angles, get().config);
    }
    set((s) => ({
      displayAngles: { ...s.displayAngles, [jointId]: safe },
      jointRuntime: {
        ...s.jointRuntime,
        [jointId]: {
          ...s.jointRuntime[jointId],
          commandedAngle: safe,
          moving: true,
          lastError: null,
        },
      },
    }));
    return safe;
  },

  setJointConfirmed: (jointId, angle, message) => {
    set((s) => ({
      jointRuntime: {
        ...s.jointRuntime,
        [jointId]: {
          ...s.jointRuntime[jointId],
          confirmedAngle: typeof angle === 'number' ? angle : s.jointRuntime[jointId].commandedAngle,
          lastAckAt: Date.now(),
          lastError: message && message.toLowerCase().includes('error') ? message : null,
          moving: false,
        },
      },
    }));
  },

  setJointError: (jointId, error) => {
    if (!jointId) {
      set({ lastError: error });
      return;
    }
    set((s) => ({
      lastError: error,
      jointRuntime: {
        ...s.jointRuntime,
        [jointId]: {
          ...s.jointRuntime[jointId],
          lastError: error,
          moving: false,
        },
      },
    }));
  },

  currentMovement: 'stand',
  gait: 'trot',
  speed: 55,
  sensitivity: 75,
  holdToMove: readBool(HOLD_TO_MOVE_KEY, false),
  keyboardEnabled: readBool(KEYBOARD_ENABLED_KEY, true),
  estopActive: false,
  physicalEstopTriggered: false,

  setCurrentMovement: (cmd) => {
    liveRobotRef.activeMovement = cmd;
    liveRobotRef.manualOverrideUntil = 0;
    set({ currentMovement: cmd });
  },
  setGait: (gait) => set({ gait }),
  setSpeed: (speed) => {
    const safe = Math.round(Math.min(100, Math.max(10, speed)));
    liveRobotRef.activeSpeed = safe;
    set({ speed: safe });
  },
  setSensitivity: (sensitivity) => set({ sensitivity: Math.round(Math.min(100, Math.max(20, sensitivity))) }),
  setHoldToMove: (holdToMove) => {
    try {
      localStorage.setItem(HOLD_TO_MOVE_KEY, String(holdToMove));
    } catch {
      // ignore
    }
    set({ holdToMove });
  },
  setKeyboardEnabled: (keyboardEnabled) => {
    try {
      localStorage.setItem(KEYBOARD_ENABLED_KEY, String(keyboardEnabled));
    } catch {
      // ignore
    }
    set({ keyboardEnabled });
  },
  setEstopActive: (active, physical = false) => {
    if (active) {
      liveRobotRef.activeMovement = 'stop';
      liveRobotRef.isHoldingMove = false;
    }
    set((s) => ({
      estopActive: active,
      physicalEstopTriggered: active ? physical || s.physicalEstopTriggered : false,
      currentMovement: active ? 'stop' : s.currentMovement,
    }));
  },

  selectedJoint: null,
  highlightedJoint: null,
  cameraPreset: 'perspective',
  cameraResetTick: 0,
  showGrid: true,
  showJointAngles: true,
  showCadReference: false,
  customCad: {
    url: null,
    fileName: null,
    format: null,
    scale: 1,
    visible: true,
  },

  setSelectedJoint: (selectedJoint) => set({ selectedJoint }),
  setHighlightedJoint: (highlightedJoint) => set({ highlightedJoint }),
  setCameraPreset: (cameraPreset) => set({ cameraPreset }),
  triggerCameraReset: () => set((s) => ({ cameraResetTick: s.cameraResetTick + 1, cameraPreset: 'perspective' })),
  setShowGrid: (showGrid) => set({ showGrid }),
  setShowJointAngles: (showJointAngles) => set({ showJointAngles }),
  setShowCadReference: (showCadReference) => set({ showCadReference }),
  setCustomCad: (patch) =>
    set((s) => {
      if (patch.url !== undefined && s.customCad.url && s.customCad.url !== patch.url && s.customCad.url.startsWith('blob:')) {
        URL.revokeObjectURL(s.customCad.url);
      }
      return { customCad: { ...s.customCad, ...patch } };
    }),

  wsUrl: readStoredWsUrl(initialConfig.defaultWsUrl),
  authToken: '',
  autoReconnect: readBool(AUTO_RECONNECT_KEY, true),
  connectionState: 'disconnected',
  authRequired: false,
  authenticated: false,
  lastError: null,
  latencyMs: null,
  reconnectAttempts: 0,
  packetStats: { sent: 0, received: 0, acked: 0, errors: 0, timeouts: 0 },
  telemetry: null,
  telemetryHistory: [],
  simStartedAt: Date.now(),

  setWsUrl: (wsUrl) => {
    try {
      localStorage.setItem(WS_URL_KEY, wsUrl.trim());
    } catch {
      // ignore
    }
    set({ wsUrl });
  },
  setAuthToken: (authToken) => set({ authToken }),
  setAutoReconnect: (autoReconnect) => {
    try {
      localStorage.setItem(AUTO_RECONNECT_KEY, String(autoReconnect));
    } catch {
      // ignore
    }
    set({ autoReconnect });
  },
  setConnectionState: (connectionState, error) =>
    set((s) => ({
      connectionState,
      lastError: error !== undefined ? error : connectionState === 'connected' ? null : s.lastError,
      authenticated: connectionState === 'disconnected' || connectionState === 'error' ? false : s.authenticated,
    })),
  setAuthStatus: (authenticated, authRequired) => set({ authenticated, authRequired }),
  setLatencyMs: (latencyMs) => set({ latencyMs }),
  incrementReconnectAttempts: () => set((s) => ({ reconnectAttempts: s.reconnectAttempts + 1 })),
  resetReconnectAttempts: () => set({ reconnectAttempts: 0 }),
  bumpPacketStat: (key) =>
    set((s) => ({
      packetStats: { ...s.packetStats, [key]: s.packetStats[key] + 1 },
    })),

  ingestTelemetry: (t) => {
    set((s) => {
      const nextRuntime = { ...s.jointRuntime };
      if (t.measuredAngles) {
        for (const id of JOINT_IDS) {
          const val = t.measuredAngles[id];
          if (typeof val === 'number') {
            nextRuntime[id] = {
              ...nextRuntime[id],
              confirmedAngle: val,
              lastAckAt: Date.now(),
            };
          }
        }
      }
      const sample: TelemetrySample = {
        timestamp: Date.now(),
        latencyMs: s.latencyMs,
        wifiRssi: t.wifiRssi,
        batteryVoltage: t.batteryVoltage,
        batteryPercent: t.batteryPercent,
        uptimeMs: t.uptimeMs,
        source: 'esp32',
      };
      return {
        telemetry: t,
        jointRuntime: nextRuntime,
        estopActive: t.estopActive || s.estopActive,
        physicalEstopTriggered: t.physicalEstopTriggered,
        telemetryHistory: [...s.telemetryHistory.slice(-59), sample],
      };
    });
  },

  appendSimTelemetrySample: () => {
    set((s) => {
      if (s.connectionState === 'connected') return s;
      const sample: TelemetrySample = {
        timestamp: Date.now(),
        latencyMs: null,
        wifiRssi: null,
        batteryVoltage: null,
        batteryPercent: null,
        uptimeMs: Date.now() - s.simStartedAt,
        source: 'simulation',
      };
      return {
        telemetryHistory: [...s.telemetryHistory.slice(-59), sample],
      };
    });
  },

  commandHistory: [],
  addCommandLog: (entry) => {
    const id = makeId('cmd');
    const record: CommandLogEntry = {
      ...entry,
      id,
      timestamp: Date.now(),
    };
    set((s) => ({
      commandHistory: [record, ...s.commandHistory].slice(0, 250),
    }));
    return id;
  },

  updateCommandLogBySeq: (seq, status, responseMessage, latencyMs) => {
    set((s) => ({
      commandHistory: s.commandHistory.map((item) =>
        item.seq === seq
          ? {
              ...item,
              status,
              responseMessage: responseMessage ?? item.responseMessage,
              latencyMs: latencyMs ?? item.latencyMs,
            }
          : item,
      ),
    }));
  },

  clearCommandHistory: () => set({ commandHistory: [] }),

  toasts: [],
  pushToast: (title, description, variant = 'info') => {
    const id = makeId('toast');
    const toast: ToastMessage = { id, title, description, variant, createdAt: Date.now() };
    set((s) => ({ toasts: [...s.toasts.slice(-3), toast] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, variant === 'error' ? 6000 : 4000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

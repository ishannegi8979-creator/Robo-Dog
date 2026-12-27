import { useCallback, useEffect } from 'react';
import type {
  ClientMessage,
  GaitMode,
  JointConfig,
  JointId,
  MovementCommand,
} from '@/types/robot';
import {
  buildEStopMessage,
  buildMovementMessage,
  buildPoseMessage,
  buildServoMessage,
  parseServerMessage,
  validateWsUrl,
} from '@/lib/protocol';
import { liveRobotRef, useRobotStore } from '@/store/useRobotStore';

interface PendingCommand {
  seq: number;
  sentAt: number;
  timer: number;
  forType: ClientMessage['type'];
}

const CONTINUOUS_MOVEMENTS = new Set<MovementCommand>([
  'forward',
  'backward',
  'turn_left',
  'turn_right',
  'wave',
  'dance',
]);

// Singleton socket state so every page shares ONE live ESP32 WebSocket connection.
let sharedSocket: WebSocket | null = null;
let sharedSeq = 1;
let sharedReconnectTimer: number | null = null;
let sharedConnectTimer: number | null = null;
let sharedHeartbeatTimer: number | null = null;
let sharedManualDisconnect = false;
const pendingCommands = new Map<number, PendingCommand>();
const sendTimestamps: number[] = [];

function clearTimers(): void {
  if (sharedReconnectTimer !== null) {
    window.clearTimeout(sharedReconnectTimer);
    sharedReconnectTimer = null;
  }
  if (sharedConnectTimer !== null) {
    window.clearTimeout(sharedConnectTimer);
    sharedConnectTimer = null;
  }
  if (sharedHeartbeatTimer !== null) {
    window.clearInterval(sharedHeartbeatTimer);
    sharedHeartbeatTimer = null;
  }
}

function clearPending(reason: string): void {
  const store = useRobotStore.getState();
  for (const [, p] of pendingCommands) {
    window.clearTimeout(p.timer);
    store.updateCommandLogBySeq(p.seq, 'error', reason);
  }
  pendingCommands.clear();
}

function nextSeq(): number {
  const s = sharedSeq;
  sharedSeq = sharedSeq >= 65000 ? 1 : sharedSeq + 1;
  return s;
}

function allowRateLimit(): boolean {
  const now = performance.now();
  const limit = useRobotStore.getState().config.safety.maxCommandsPerSecond;
  while (sendTimestamps.length > 0 && now - sendTimestamps[0] > 1000) {
    sendTimestamps.shift();
  }
  if (sendTimestamps.length >= limit) return false;
  sendTimestamps.push(now);
  return true;
}

function rawSend(msg: ClientMessage, summary: string, bypassRateLimit = false): boolean {
  const store = useRobotStore.getState();
  if (!sharedSocket || sharedSocket.readyState !== WebSocket.OPEN) {
    return false;
  }
  if (!bypassRateLimit && !allowRateLimit()) {
    store.pushToast('Command throttled', 'Safety rate limit prevented flooding ESP32.', 'warning');
    return false;
  }
  try {
    const seq = msg.seq ?? nextSeq();
    const payload = { ...msg, seq };
    sharedSocket.send(JSON.stringify(payload));
    store.bumpPacketStat('sent');

    if (msg.type !== 'ping' && msg.type !== 'auth') {
      store.addCommandLog({
        mode: store.operatingMode,
        type: msg.type,
        summary,
        payload,
        status: 'sent',
        seq,
      });

      const timeoutMs = store.config.safety.commandTimeoutMs;
      const timer = window.setTimeout(() => {
        if (pendingCommands.has(seq)) {
          pendingCommands.delete(seq);
          useRobotStore.getState().bumpPacketStat('timeouts');
          useRobotStore
            .getState()
            .updateCommandLogBySeq(seq, 'timeout', `No ACK from ESP32 within ${timeoutMs} ms`);
        }
      }, timeoutMs);

      pendingCommands.set(seq, {
        seq,
        sentAt: performance.now(),
        timer,
        forType: msg.type,
      });
    } else if (msg.type === 'ping') {
      pendingCommands.set(seq, {
        seq,
        sentAt: performance.now(),
        timer: window.setTimeout(() => pendingCommands.delete(seq), 3000),
        forType: 'ping',
      });
    }
    return true;
  } catch (err) {
    store.bumpPacketStat('errors');
    store.setConnectionState('error', `WebSocket send failed: ${(err as Error).message}`);
    return false;
  }
}

export function connectEsp32Socket(): void {
  const store = useRobotStore.getState();
  const check = validateWsUrl(store.wsUrl);
  if (!check.valid) {
    store.setConnectionState('error', check.error ?? 'Invalid WebSocket URL.');
    store.pushToast('Invalid WebSocket URL', check.error, 'error');
    return;
  }
  if (check.mixedContentRisk) {
    store.pushToast(
      'Mixed-content risk',
      'Browsers on https:// block unencrypted ws:// connections. Run locally on http:// or use a wss:// gateway.',
      'warning',
    );
  }

  sharedManualDisconnect = false;
  clearTimers();
  if (sharedSocket) {
    try {
      sharedSocket.close();
    } catch {
      // ignore
    }
    sharedSocket = null;
  }

  store.setConnectionState('connecting', null);
  store.addCommandLog({
    mode: store.operatingMode,
    type: 'system',
    summary: `Connecting to ${store.wsUrl}`,
    payload: { url: store.wsUrl },
    status: 'queued',
  });

  let ws: WebSocket;
  try {
    ws = new WebSocket(store.wsUrl.trim());
  } catch (err) {
    store.setConnectionState('error', (err as Error).message);
    store.pushToast('Connection failed', (err as Error).message, 'error');
    return;
  }

  sharedSocket = ws;

  const connectTimeoutMs = store.config.safety.wsConnectTimeoutMs;
  sharedConnectTimer = window.setTimeout(() => {
    if (ws.readyState !== WebSocket.OPEN) {
      try {
        ws.close();
      } catch {
        // ignore
      }
      const s = useRobotStore.getState();
      s.setConnectionState('error', `Connection timed out after ${connectTimeoutMs} ms.`);
      s.pushToast('ESP32 unreachable', `Timed out connecting to ${s.wsUrl}`, 'error');
      scheduleReconnect();
    }
  }, connectTimeoutMs);

  ws.onopen = () => {
    if (sharedConnectTimer !== null) {
      window.clearTimeout(sharedConnectTimer);
      sharedConnectTimer = null;
    }
    const s = useRobotStore.getState();
    s.resetReconnectAttempts();
    s.setConnectionState('connected', null);
    s.pushToast('ESP32 connected', `WebSocket open to ${s.wsUrl}`, 'success');

    // Automatically transmit configured auth token if provided
    if (s.authToken.trim()) {
      s.setConnectionState('authenticating', null);
      rawSend({ type: 'auth', token: s.authToken.trim(), seq: nextSeq() }, 'Authenticate session', true);
    }

    // Start heartbeat ping interval
    const hbMs = Math.max(300, s.config.safety.heartbeatIntervalMs);
    sharedHeartbeatTimer = window.setInterval(() => {
      if (sharedSocket?.readyState === WebSocket.OPEN) {
        rawSend({ type: 'ping', timestamp: Date.now(), seq: nextSeq() }, 'Heartbeat ping', true);
      }
    }, hbMs);
  };

  ws.onmessage = (event) => {
    const s = useRobotStore.getState();
    s.bumpPacketStat('received');
    const parsed = parseServerMessage(String(event.data));
    if (!parsed.ok) {
      s.bumpPacketStat('errors');
      s.addCommandLog({
        mode: s.operatingMode,
        type: 'parse_error',
        summary: parsed.error,
        payload: { raw: String(event.data).slice(0, 240) },
        status: 'error',
      });
      return;
    }

    const msg = parsed.data;
    switch (msg.type) {
      case 'telemetry':
        s.ingestTelemetry(msg);
        break;

      case 'pong': {
        const latency = Math.max(0, Date.now() - msg.timestamp);
        s.setLatencyMs(latency);
        if (typeof msg.seq === 'number' && pendingCommands.has(msg.seq)) {
          const p = pendingCommands.get(msg.seq)!;
          window.clearTimeout(p.timer);
          pendingCommands.delete(msg.seq);
        }
        break;
      }

      case 'auth_result':
        s.setAuthStatus(msg.authenticated, msg.authRequired);
        if (msg.authenticated) {
          s.setConnectionState('connected', null);
          s.pushToast('Authenticated', 'Remote control token accepted by ESP32.', 'success');
        } else if (msg.authRequired) {
          s.setConnectionState('error', msg.message ?? 'ESP32 rejected authentication token.');
          s.pushToast('Authentication failed', msg.message ?? 'Check your ESP32 auth token.', 'error');
        }
        break;

      case 'ack': {
        s.bumpPacketStat('acked');
        let latencyMs: number | undefined;
        if (typeof msg.seq === 'number' && pendingCommands.has(msg.seq)) {
          const p = pendingCommands.get(msg.seq)!;
          window.clearTimeout(p.timer);
          latencyMs = Math.round(performance.now() - p.sentAt);
          pendingCommands.delete(msg.seq);
          s.setLatencyMs(latencyMs);
        }
        if (msg.joint) {
          s.setJointConfirmed(msg.joint, msg.angle, msg.message);
        }
        if (typeof msg.seq === 'number') {
          s.updateCommandLogBySeq(
            msg.seq,
            msg.applied === false ? 'rejected' : 'acknowledged',
            msg.message ?? 'Applied by ESP32',
            latencyMs,
          );
        }
        break;
      }

      case 'error': {
        s.bumpPacketStat('errors');
        if (typeof msg.seq === 'number' && pendingCommands.has(msg.seq)) {
          const p = pendingCommands.get(msg.seq)!;
          window.clearTimeout(p.timer);
          pendingCommands.delete(msg.seq);
          s.updateCommandLogBySeq(msg.seq, 'error', `${msg.code}: ${msg.message}`);
        }
        s.setJointError(undefined, `${msg.code}: ${msg.message}`);
        s.pushToast(`ESP32 Error (${msg.code})`, msg.message, 'error');
        break;
      }
    }
  };

  ws.onerror = () => {
    const s = useRobotStore.getState();
    s.bumpPacketStat('errors');
    s.setConnectionState(
      'error',
      `Unable to establish WebSocket connection to ${s.wsUrl}. Confirm ESP32 power, Wi-Fi network, and firmware.`,
    );
  };

  ws.onclose = (ev) => {
    clearTimers();
    clearPending(`Connection closed (code ${ev.code})`);
    sharedSocket = null;
    const s = useRobotStore.getState();

    // Connection-loss safety: immediately halt continuous movement
    if (s.config.safety.autoStopOnDisconnect && CONTINUOUS_MOVEMENTS.has(s.currentMovement)) {
      s.setCurrentMovement('stop');
      s.pushToast(
        'Safety stop engaged',
        'Continuous movement stopped because the ESP32 WebSocket disconnected.',
        'warning',
      );
    }

    if (sharedManualDisconnect) {
      s.setConnectionState('disconnected', null);
      s.pushToast('Disconnected', 'ESP32 WebSocket session closed.', 'info');
      return;
    }

    if (s.connectionState !== 'error') {
      s.setConnectionState('disconnected', `Socket closed (code ${ev.code})`);
    }
    scheduleReconnect();
  };
}

function scheduleReconnect(): void {
  if (sharedManualDisconnect) return;
  const s = useRobotStore.getState();
  if (!s.autoReconnect) return;

  const base = s.config.safety.reconnectBackoffBaseMs;
  const max = s.config.safety.reconnectMaxBackoffMs;
  const attempt = s.reconnectAttempts;
  const delay = Math.min(max, Math.round(base * Math.pow(1.6, attempt)));

  s.incrementReconnectAttempts();
  s.setConnectionState('reconnecting', `Reconnecting in ${(delay / 1000).toFixed(1)}s (attempt ${attempt + 1})…`);

  sharedReconnectTimer = window.setTimeout(() => {
    if (!sharedManualDisconnect && useRobotStore.getState().autoReconnect) {
      connectEsp32Socket();
    }
  }, delay);
}

export function disconnectEsp32Socket(): void {
  sharedManualDisconnect = true;
  clearTimers();
  clearPending('Disconnected by user');
  if (sharedSocket) {
    try {
      sharedSocket.close(1000, 'Client disconnected');
    } catch {
      // ignore
    }
    sharedSocket = null;
  }
  const s = useRobotStore.getState();
  if (CONTINUOUS_MOVEMENTS.has(s.currentMovement)) {
    s.setCurrentMovement('stop');
  }
  s.setConnectionState('disconnected', null);
}

export function sendMovementCommand(command: MovementCommand, speed?: number, gait?: GaitMode): void {
  const s = useRobotStore.getState();
  if (s.estopActive && command !== 'stop') {
    s.pushToast('Emergency Stop active', 'Reset E-Stop before issuing movement commands.', 'error');
    return;
  }
  const useSpeed = speed ?? s.speed;
  const useGait = gait ?? s.gait;
  liveRobotRef.activeSpeed = useSpeed;
  s.setCurrentMovement(command);

  const seq = nextSeq();
  const msg = buildMovementMessage(command, useSpeed, useGait, seq);

  if (s.operatingMode === 'hardware' && s.connectionState === 'connected') {
    rawSend(msg, `Move: ${command} (${useGait}, ${useSpeed}%)`, command === 'stop');
  } else {
    s.addCommandLog({
      mode: s.operatingMode,
      type: 'movement',
      summary:
        s.operatingMode === 'hardware'
          ? `Move blocked (ESP32 offline): ${command}`
          : `Simulated move: ${command} (${useGait}, ${useSpeed}%)`,
      payload: msg,
      status: s.operatingMode === 'hardware' ? 'error' : 'simulated',
      seq,
      responseMessage:
        s.operatingMode === 'hardware'
          ? 'No active ESP32 WebSocket connection'
          : 'Simulated locally — no hardware packet transmitted',
    });
    if (s.operatingMode === 'hardware' && command !== 'stop') {
      s.pushToast('ESP32 offline', 'Connect in ESP32 Connection page to command physical servos.', 'warning');
    }
  }
}

export function sendServoCommand(jointId: JointId, angle: number): void {
  const s = useRobotStore.getState();
  if (s.estopActive) {
    s.pushToast('Emergency Stop active', 'Servo outputs locked until E-Stop is reset.', 'error');
    return;
  }
  const safe = s.setJointCommandedAngle(jointId, angle, true);
  const seq = nextSeq();
  const msg = buildServoMessage(jointId, safe, s.config, seq);

  if (s.operatingMode === 'hardware' && s.connectionState === 'connected') {
    rawSend(msg, `Servo ${jointId} → ${safe.toFixed(1)}°`);
  } else {
    s.addCommandLog({
      mode: s.operatingMode,
      type: 'servo',
      summary:
        s.operatingMode === 'hardware'
          ? `Servo ${jointId} offline (${safe.toFixed(1)}°)`
          : `Simulated ${jointId} → ${safe.toFixed(1)}°`,
      payload: msg,
      status: s.operatingMode === 'hardware' ? 'error' : 'simulated',
      seq,
      responseMessage:
        s.operatingMode === 'hardware' ? 'Not sent: ESP32 disconnected' : 'Previewed on 3D rig',
    });
  }
}

export function sendCalibrationUpdate(joint: JointConfig): void {
  const s = useRobotStore.getState();
  const seq = nextSeq();
  const msg: ClientMessage = {
    type: 'calibration',
    joint: joint.id,
    neutralAngle: joint.neutralAngle,
    minAngle: joint.minAngle,
    maxAngle: joint.maxAngle,
    direction: joint.direction,
    calibrationOffset: joint.calibrationOffset,
    seq,
  };
  if (s.connectionState === 'connected') {
    rawSend(msg, `Calibrate ${joint.shortLabel} (neutral ${joint.neutralAngle}°, off ${joint.calibrationOffset}°)`, true);
    s.pushToast('Calibration sent', `Awaiting ESP32 ACK for ${joint.label}.`, 'info');
  } else {
    s.addCommandLog({
      mode: s.operatingMode,
      type: 'calibration',
      summary: `Saved locally: ${joint.label} calibration`,
      payload: msg,
      status: 'simulated',
      seq,
      responseMessage: 'Stored locally; connect ESP32 to push to hardware',
    });
    s.pushToast('Saved locally', 'Connect ESP32 to synchronize calibration onto hardware.', 'success');
  }
}

export function sendNeutralPose(): void {
  const s = useRobotStore.getState();
  if (s.estopActive) {
    s.pushToast('Emergency Stop active', 'Reset E-Stop before moving to neutral pose.', 'error');
    return;
  }
  const angles: Record<string, number> = {};
  for (const j of s.config.joints) {
    angles[j.id] = Math.min(j.maxAngle, Math.max(j.minAngle, j.neutralAngle + j.calibrationOffset));
  }
  s.setCurrentMovement('stand');
  const seq = nextSeq();
  const msg = buildPoseMessage(angles, s.config, seq, 350);
  if (s.operatingMode === 'hardware' && s.connectionState === 'connected') {
    rawSend(msg, 'Neutral standing pose', true);
  } else {
    s.addCommandLog({
      mode: s.operatingMode,
      type: 'pose',
      summary: 'Simulated neutral standing pose',
      payload: msg,
      status: 'simulated',
      seq,
    });
  }
}

export function triggerEmergencyStop(releaseTorque = false): void {
  const s = useRobotStore.getState();
  s.setEstopActive(true, false);
  const seq = nextSeq();
  const msg = buildEStopMessage(seq, releaseTorque);

  if (sharedSocket?.readyState === WebSocket.OPEN) {
    rawSend(msg, releaseTorque ? 'EMERGENCY STOP (torque released)' : 'EMERGENCY STOP', true);
  } else {
    s.addCommandLog({
      mode: s.operatingMode,
      type: 'emergency_stop',
      summary: 'EMERGENCY STOP engaged locally',
      payload: msg,
      status: s.operatingMode === 'hardware' ? 'error' : 'simulated',
      seq,
      responseMessage:
        s.operatingMode === 'hardware'
          ? 'ESP32 offline — verify physical E-Stop switch!'
          : 'Simulation halted immediately',
    });
  }
  s.pushToast(
    'EMERGENCY STOP ENGAGED',
    'All movement commands locked. Confirm physical robot clearance before resetting.',
    'error',
  );
}

export function resetEmergencyStop(): void {
  const s = useRobotStore.getState();
  if (s.physicalEstopTriggered) {
    s.pushToast(
      'Physical E-Stop still engaged',
      'Release the physical hardware E-Stop switch first.',
      'warning',
    );
    return;
  }
  s.setEstopActive(false, false);
  if (sharedSocket?.readyState === WebSocket.OPEN) {
    rawSend({ type: 'reset_estop', seq: nextSeq() }, 'Reset Emergency Stop', true);
  }
  s.pushToast('Emergency Stop cleared', 'Robot controls unlocked. Verify stance before moving.', 'success');
}

export function useESP32Controls() {
  const connect = useCallback(() => connectEsp32Socket(), []);
  const disconnect = useCallback(() => disconnectEsp32Socket(), []);
  const move = useCallback(
    (cmd: MovementCommand, speed?: number, gait?: GaitMode) => sendMovementCommand(cmd, speed, gait),
    [],
  );
  const setServo = useCallback((id: JointId, angle: number) => sendServoCommand(id, angle), []);
  const estop = useCallback((releaseTorque = false) => triggerEmergencyStop(releaseTorque), []);
  const resetEstop = useCallback(() => resetEmergencyStop(), []);

  useEffect(() => {
    const onUnload = () => {
      if (sharedSocket?.readyState === WebSocket.OPEN) {
        try {
          sharedSocket.send(JSON.stringify(buildMovementMessage('stop', 0, 'trot', nextSeq())));
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  return {
    connect,
    disconnect,
    move,
    setServo,
    estop,
    resetEstop,
  };
}

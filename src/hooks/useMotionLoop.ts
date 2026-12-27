import { useEffect } from 'react';
import { JOINT_IDS } from '@/types/robot';
import { computeBodyPoseFromAngles, evaluateMovement, getCycleFrequencyHz } from '@/lib/kinematics';
import { liveRobotRef, useRobotStore } from '@/store/useRobotStore';
import { sendMovementCommand } from './useESP32Socket';

const CONTINUOUS_CMDS = new Set([
  'forward',
  'backward',
  'turn_left',
  'turn_right',
  'wave',
  'dance',
]);

/**
 * Single centralized kinematics & safety loop running at display refresh rate.
 * Updates liveRobotRef directly (zero React re-renders per frame) and syncs
 * UI angle readouts at a smooth throttled ~8 Hz cadence.
 */
export function useMotionLoop(): void {
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastUiSync = lastTime;
    let lastSample = lastTime;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const state = useRobotStore.getState();
      const { config, currentMovement, speed, gait, estopActive, operatingMode, telemetry } = state;

      // In hardware mode with real measured joint feedback, mirror physical feedback smoothly
      const useHardwareFeedback =
        operatingMode === 'hardware' &&
        state.connectionState === 'connected' &&
        telemetry?.feedbackAvailable &&
        telemetry?.measuredAngles;

      if (useHardwareFeedback && telemetry?.measuredAngles) {
        const lerpAlpha = 1 - Math.exp(-dt * 14);
        for (const id of JOINT_IDS) {
          const measured = telemetry.measuredAngles[id];
          if (typeof measured === 'number') {
            liveRobotRef.angles[id] += (measured - liveRobotRef.angles[id]) * lerpAlpha;
          }
        }
        liveRobotRef.pose = computeBodyPoseFromAngles(liveRobotRef.angles, config);
      } else if (!estopActive && now >= liveRobotRef.manualOverrideUntil) {
        const runSpeed = liveRobotRef.activeSpeed || speed;
        const freq = getCycleFrequencyHz(currentMovement, gait, runSpeed);
        if (freq > 0) {
          liveRobotRef.gaitPhase = (liveRobotRef.gaitPhase + dt * freq) % 1;
        }
        const evalRes = evaluateMovement(
          currentMovement,
          liveRobotRef.gaitPhase,
          runSpeed,
          gait,
          config,
          currentMovement === 'stop' ? liveRobotRef.angles : undefined,
        );

        const lerpAlpha = 1 - Math.exp(-dt * 11);
        for (const id of JOINT_IDS) {
          liveRobotRef.targetAngles[id] = evalRes.angles[id];
          liveRobotRef.angles[id] += (evalRes.angles[id] - liveRobotRef.angles[id]) * lerpAlpha;
        }
        liveRobotRef.pose = {
          ...evalRes.pose,
          bodyHeight: liveRobotRef.pose.bodyHeight + (evalRes.pose.bodyHeight - liveRobotRef.pose.bodyHeight) * lerpAlpha,
          pitchRad: liveRobotRef.pose.pitchRad + (evalRes.pose.pitchRad - liveRobotRef.pose.pitchRad) * lerpAlpha,
          rollRad: liveRobotRef.pose.rollRad + (evalRes.pose.rollRad - liveRobotRef.pose.rollRad) * lerpAlpha,
          shiftZ: liveRobotRef.pose.shiftZ + (evalRes.pose.shiftZ - liveRobotRef.pose.shiftZ) * lerpAlpha,
          yawHintRad: liveRobotRef.pose.yawHintRad + (evalRes.pose.yawHintRad - liveRobotRef.pose.yawHintRad) * lerpAlpha,
        };
      }

      // Throttled UI numeric sync (~8 Hz) for silky performance
      if (now - lastUiSync >= 120) {
        lastUiSync = now;
        if (now >= liveRobotRef.manualOverrideUntil) {
          state.syncDisplayAngles(liveRobotRef.angles);
        }
      }

      // Append simulation timeline point once per second (explicitly tagged 'simulation')
      if (now - lastSample >= 1000) {
        lastSample = now;
        state.appendSimTelemetrySample();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    // Safety: halt continuous movement on lost focus or hidden tab
    const safeStopOnFocusLoss = () => {
      const s = useRobotStore.getState();
      if (s.config.safety.autoStopOnBlur && CONTINUOUS_CMDS.has(s.currentMovement)) {
        sendMovementCommand('stop', 0, s.gait);
        s.pushToast(
          'Auto-stop triggered',
          'Window focus lost — movement halted safely.',
          'warning',
        );
      }
    };

    const onVisibility = () => {
      if (document.hidden) safeStopOnFocusLoss();
    };

    window.addEventListener('blur', safeStopOnFocusLoss);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('blur', safeStopOnFocusLoss);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}

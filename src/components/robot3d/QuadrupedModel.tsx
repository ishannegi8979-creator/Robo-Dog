import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { JointConfig, JointId, LegId, RobotConfig, RobotDimensions } from '@/types/robot';
import { servoToLogicalAngle } from '@/lib/kinematics';
import { getJointConfigMap } from '@/lib/robotConfig';
import { liveRobotRef } from '@/store/useRobotStore';

const DEG2RAD = Math.PI / 180;

interface QuadrupedModelProps {
  config: RobotConfig;
  theme: 'dark' | 'light';
  selectedJoint: JointId | null;
  highlightedJoint: JointId | null;
  showJointAngles: boolean;
  estopActive: boolean;
  entranceAnimate?: boolean;
  onSelectJoint?: (id: JointId) => void;
}

function buildRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  const rr = Math.min(r, hw * 0.9, hh * 0.9);
  s.moveTo(-hw + rr, -hh);
  s.lineTo(hw - rr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  s.lineTo(hw, hh - rr);
  s.quadraticCurveTo(hw, hh, hw - rr, hh);
  s.lineTo(-hw + rr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  s.lineTo(-hw, -hh + rr);
  s.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  return s;
}

/**
 * Tapered upper-leg arm with circular hip root (r1) at (0,0) and rounded knee tip (r2) at (0,-length).
 * Closely matches the cream thigh linkage on `dog main body*`.
 */
function buildTaperedLinkShape(length: number, r1: number, r2: number): THREE.Shape {
  const s = new THREE.Shape();
  // Exact tangent angle between circles centered at (0,0) and (0,-length)
  const sinAlpha = THREE.MathUtils.clamp((r1 - r2) / Math.max(0.05, length), -0.85, 0.85);
  const alpha = Math.asin(sinAlpha);

  // Top arc from left tangent to right tangent across +Y
  s.absarc(0, 0, r1, Math.PI + alpha, -alpha, true);
  // Bottom arc around knee tip (0, -length)
  s.absarc(0, -length, r2, -alpha, Math.PI + alpha, true);
  s.closePath();
  return s;
}

/**
 * Slotted lower-leg linkage bar with central elongated cutout matching the dark grey shin in CAD.
 */
function buildSlottedShinShape(length: number, rTop: number, rBot: number): THREE.Shape {
  const shape = buildTaperedLinkShape(length, rTop, rBot);

  const slotMarginTop = rTop + 0.08;
  const slotMarginBot = rBot + 0.14;
  if (length > slotMarginTop + slotMarginBot + 0.08) {
    const hole = new THREE.Path();
    const yTop = -slotMarginTop;
    const yBot = -(length - slotMarginBot);
    const halfW = Math.min(rTop, rBot) * 0.34;
    hole.absarc(0, yTop, halfW, Math.PI, 0, true);
    hole.absarc(0, yBot, halfW, 0, Math.PI, true);
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

/**
 * Side profile of the rounded-trapezoid snout/head assembly extruded along X (centered).
 * In Shape coordinates: X maps to robot +Z (forward), Y maps to robot +Y (up).
 */
function buildHeadProfileShape(): THREE.Shape {
  const s = new THREE.Shape();
  // Rear attaches at x=0 (torso front), extends to x=0.56 (snout tip)
  s.moveTo(-0.08, -0.22);
  s.lineTo(0.28, -0.22);
  s.quadraticCurveTo(0.49, -0.21, 0.56, -0.05);
  s.lineTo(0.57, 0.08);
  s.quadraticCurveTo(0.56, 0.17, 0.44, 0.21);
  s.lineTo(0.14, 0.28);
  s.quadraticCurveTo(0.02, 0.29, -0.08, 0.25);
  s.closePath();
  return s;
}

/**
 * Droop ear tab profile hugging each cheek side of the head (matches CAD screenshot).
 */
function buildEarTabShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.10, 0.16);
  s.quadraticCurveTo(0.06, 0.20, 0.10, 0.04);
  s.lineTo(0.11, -0.10);
  s.quadraticCurveTo(0.09, -0.19, 0.00, -0.18);
  s.quadraticCurveTo(-0.11, -0.17, -0.12, -0.04);
  s.closePath();
  return s;
}

/**
 * Triangular-rounded sensor cutout on the dark charcoal forehead brow plate.
 */
function buildBrowNotchShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0.045);
  s.quadraticCurveTo(0.045, 0.01, 0.036, -0.032);
  s.lineTo(-0.036, -0.032);
  s.quadraticCurveTo(-0.045, 0.01, 0, 0.045);
  return s;
}

interface JointSpriteController {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  lastText: string;
}

function drawBadgeCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  text: string,
  active: boolean,
): void {
  ctx.clearRect(0, 0, w, h);
  const r = h / 2 - 4;
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, r);
  ctx.fillStyle = active ? '#e29d43' : 'rgba(18, 20, 26, 0.88)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = active ? '#fce6bd' : 'rgba(214, 188, 148, 0.52)';
  ctx.stroke();

  ctx.font = '600 28px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = active ? '#11100e' : '#f3ede2';
  ctx.fillText(text, w / 2, h / 2 + 1);
}

const JointBadgeSprite: React.FC<{
  position: [number, number, number];
  shortLabel: string;
  visible: boolean;
  active: boolean;
  onRegister: (ctrl: JointSpriteController | null) => void;
}> = ({ position, shortLabel, visible, active, onRegister }) => {
  const ctrl = useMemo<JointSpriteController>(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    drawBadgeCanvas(ctx, 256, 64, `${shortLabel} 90°`, active);
    const sprite = new THREE.Sprite();
    return { sprite, canvas, ctx, texture, lastText: `${shortLabel} 90°|${active}` };
  }, [shortLabel]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    return () => {
      ctrl.texture.dispose();
    };
  }, [ctrl]);

  useEffect(() => {
    const key = `${shortLabel} 90°|${active}`;
    if (ctrl.lastText.endsWith(`|${active}`) === false) {
      const textPart = ctrl.lastText.split('|')[0];
      drawBadgeCanvas(ctrl.ctx, 256, 64, textPart, active);
      ctrl.texture.needsUpdate = true;
      ctrl.lastText = `${textPart}|${active}` || key;
    }
  }, [active, ctrl, shortLabel]);

  return (
    <sprite
      ref={(el) => {
        if (el) {
          ctrl.sprite = el;
          onRegister(ctrl);
        } else {
          onRegister(null);
        }
      }}
      position={position}
      scale={[0.72, 0.18, 1]}
      visible={visible}
      renderOrder={20}
    >
      <spriteMaterial map={ctrl.texture} transparent depthTest={false} sizeAttenuation />
    </sprite>
  );
};

interface LegRigRefs {
  leg: LegId;
  hipId: JointId;
  kneeId: JointId;
  hipGroup: THREE.Group | null;
  kneeGroup: THREE.Group | null;
  hipBadge: JointSpriteController | null;
  kneeBadge: JointSpriteController | null;
  footRing: THREE.Mesh | null;
}

export const QuadrupedModel: React.FC<QuadrupedModelProps> = ({
  config,
  theme,
  selectedJoint,
  highlightedJoint,
  showJointAngles,
  estopActive,
  entranceAnimate = false,
  onSelectJoint,
}) => {
  const dims: RobotDimensions = config.dimensions;
  const bodyGroupRef = useRef<THREE.Group>(null);
  const entranceRef = useRef(entranceAnimate ? 0 : 1);
  const eyeLedRef = useRef<THREE.MeshStandardMaterial>(null);

  const legRefs = useRef<Record<LegId, LegRigRefs>>({
    front_left: { leg: 'front_left', hipId: 'front_left_hip', kneeId: 'front_left_knee', hipGroup: null, kneeGroup: null, hipBadge: null, kneeBadge: null, footRing: null },
    front_right: { leg: 'front_right', hipId: 'front_right_hip', kneeId: 'front_right_knee', hipGroup: null, kneeGroup: null, hipBadge: null, kneeBadge: null, footRing: null },
    rear_left: { leg: 'rear_left', hipId: 'rear_left_hip', kneeId: 'rear_left_knee', hipGroup: null, kneeGroup: null, hipBadge: null, kneeBadge: null, footRing: null },
    rear_right: { leg: 'rear_right', hipId: 'rear_right_hip', kneeId: 'rear_right_knee', hipGroup: null, kneeGroup: null, hipBadge: null, kneeBadge: null, footRing: null },
  });

  const jointConfigMap = useMemo(() => getJointConfigMap(config), [config]);

  // Shared materials inspired directly by `dog main body*` (cream PLA + charcoal graphite hardware)
  const materials = useMemo(() => {
    const cream = new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? '#e7d4b3' : '#ecd9b9',
      roughness: 0.56,
      metalness: 0.04,
    });
    const graphite = new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? '#40454d' : '#4a4f57',
      roughness: 0.42,
      metalness: 0.36,
    });
    const darkTrim = new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? '#25282e' : '#31353c',
      roughness: 0.35,
      metalness: 0.45,
    });
    const shinMat = new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? '#565c66' : '#5e646e',
      roughness: 0.38,
      metalness: 0.48,
    });
    const bronze = new THREE.MeshStandardMaterial({
      color: '#c9a97e',
      roughness: 0.3,
      metalness: 0.78,
    });
    const highlight = new THREE.MeshStandardMaterial({
      color: '#e29d43',
      emissive: '#d48224',
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.5,
    });
    const lensGlass = new THREE.MeshStandardMaterial({
      color: '#101318',
      roughness: 0.08,
      metalness: 0.85,
    });
    return { cream, graphite, darkTrim, shinMat, bronze, highlight, lensGlass };
  }, [theme]);

  React.useEffect(() => {
    return () => {
      materials.cream.dispose();
      materials.graphite.dispose();
      materials.darkTrim.dispose();
      materials.shinMat.dispose();
      materials.bronze.dispose();
      materials.highlight.dispose();
      materials.lensGlass.dispose();
    };
  }, [materials]);

  // Procedural CAD geometries memoized against configurable dimensions
  const geos = useMemo(() => {
    const halfBayLen = Math.max(0.36, dims.bodyLength * 0.28);
    const bayWidth = dims.bodyWidth * 0.76;
    const bayHeight = dims.bodyHeight * 0.86;

    const coreBay = new THREE.ExtrudeGeometry(buildRoundedRectShape(bayWidth, bayHeight, 0.075), {
      depth: halfBayLen * 2,
      bevelEnabled: true,
      bevelSegments: 4,
      bevelSize: 0.032,
      bevelThickness: 0.032,
    });
    coreBay.center();

    const shoulderWidth = dims.bodyWidth * 0.94;
    const shoulderHeight = dims.bodyHeight * 0.92;
    const shoulderDepth = dims.bodyLength * 0.27;
    const shoulderBlock = new THREE.ExtrudeGeometry(
      buildRoundedRectShape(shoulderWidth, shoulderHeight, 0.14),
      {
        depth: shoulderDepth,
        bevelEnabled: true,
        bevelSegments: 5,
        bevelSize: 0.045,
        bevelThickness: 0.045,
      },
    );
    shoulderBlock.center();

    const topLid = new THREE.ExtrudeGeometry(
      buildRoundedRectShape(bayWidth * 0.74, 0.05, 0.02),
      {
        depth: halfBayLen * 1.66,
        bevelEnabled: true,
        bevelSegments: 3,
        bevelSize: 0.015,
        bevelThickness: 0.015,
      },
    );
    topLid.center();

    const sideRib = new THREE.ExtrudeGeometry(
      buildRoundedRectShape(0.055, 0.068, 0.02),
      {
        depth: halfBayLen * 1.48,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.012,
        bevelThickness: 0.012,
      },
    );
    sideRib.center();

    const rearHatch = new THREE.ExtrudeGeometry(
      buildRoundedRectShape(shoulderWidth * 0.42, 0.05, 0.018),
      {
        depth: shoulderDepth * 0.68,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.012,
        bevelThickness: 0.012,
      },
    );
    rearHatch.center();

    // Head snout (rotated so profile X -> +Z forward, extrusion depth -> X width)
    const headShape = buildHeadProfileShape();
    const headWidth = dims.bodyWidth * 0.62;
    const head = new THREE.ExtrudeGeometry(headShape, {
      depth: headWidth,
      curveSegments: 24,
      bevelEnabled: true,
      bevelSegments: 5,
      bevelSize: 0.045,
      bevelThickness: 0.048,
    });
    head.translate(0, 0, -headWidth / 2);
    head.rotateY(-Math.PI / 2); // Shape +X -> World +Z

    // Ear tabs flanking head cheeks (thicker & smoothly rounded matching CAD)
    const ear = new THREE.ExtrudeGeometry(buildEarTabShape(), {
      depth: 0.068,
      curveSegments: 20,
      bevelEnabled: true,
      bevelSegments: 4,
      bevelSize: 0.025,
      bevelThickness: 0.024,
    });
    ear.translate(0, 0, -0.034);
    ear.rotateY(-Math.PI / 2);

    // Forehead brow notch
    const browNotch = new THREE.ExtrudeGeometry(buildBrowNotchShape(), {
      depth: 0.025,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.008,
      bevelThickness: 0.008,
    });
    browNotch.center();

    // Thigh (upper leg): rotated so Shape X/Y lies in robot YZ plane (X = thickness!)
    const thighShape = buildTaperedLinkShape(dims.thighLength, 0.245, 0.125);
    const thighDepth = 0.145;
    const thigh = new THREE.ExtrudeGeometry(thighShape, {
      depth: thighDepth,
      curveSegments: 24,
      bevelEnabled: true,
      bevelSegments: 5,
      bevelSize: 0.02,
      bevelThickness: 0.02,
    });
    thigh.translate(0, 0, -thighDepth / 2);
    thigh.rotateY(Math.PI / 2); // Keep X lateral, Y vertical, Z fore-aft

    // Slotted Shin (lower leg)
    const shinShape = buildSlottedShinShape(dims.shinLength, 0.095, 0.072);
    const shinDepth = 0.072;
    const shin = new THREE.ExtrudeGeometry(shinShape, {
      depth: shinDepth,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.012,
      bevelThickness: 0.012,
    });
    shin.translate(0, 0, -shinDepth / 2);
    shin.rotateY(Math.PI / 2);

    return {
      coreBay,
      shoulderBlock,
      topLid,
      sideRib,
      rearHatch,
      head,
      ear,
      browNotch,
      thigh,
      shin,
      bayWidth,
      bayHeight,
      shoulderWidth,
      shoulderHeight,
      shoulderDepth,
      halfBayLen,
    };
  }, [dims]);

  // Dispose procedural geometries on change/unmount
  React.useEffect(() => {
    return () => {
      geos.coreBay.dispose();
      geos.shoulderBlock.dispose();
      geos.topLid.dispose();
      geos.sideRib.dispose();
      geos.rearHatch.dispose();
      geos.head.dispose();
      geos.ear.dispose();
      geos.browNotch.dispose();
      geos.thigh.dispose();
      geos.shin.dispose();
    };
  }, [geos]);

  // 60 FPS animation loop reading directly from liveRobotRef (zero React re-renders!)
  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta);
    if (entranceRef.current < 1) {
      entranceRef.current = Math.min(1, entranceRef.current + dt * 1.15);
    }
    const easeOut = 1 - Math.pow(1 - entranceRef.current, 3);

    const { angles, pose } = liveRobotRef;

    if (bodyGroupRef.current) {
      const dropOffset = (1 - easeOut) * 0.55;
      bodyGroupRef.current.position.y = pose.bodyHeight + dropOffset;
      bodyGroupRef.current.position.z = pose.shiftZ;
      bodyGroupRef.current.rotation.x = pose.pitchRad;
      bodyGroupRef.current.rotation.z = pose.rollRad;
      bodyGroupRef.current.rotation.y = pose.yawHintRad;
      bodyGroupRef.current.scale.setScalar(0.92 + 0.08 * easeOut);
    }

    // Subtle snout LED pulse (electric amber normal, crimson on E-Stop)
    if (eyeLedRef.current) {
      const pulse = 0.65 + 0.35 * Math.sin(state.clock.elapsedTime * (estopActive ? 8 : 2.2));
      eyeLedRef.current.emissive.set(estopActive ? '#e45c52' : '#e29d43');
      eyeLedRef.current.color.set(estopActive ? '#ff8078' : '#f7c980');
      eyeLedRef.current.emissiveIntensity = estopActive ? 1.8 * pulse : 0.9 * pulse;
    }

    const legs: LegId[] = ['front_left', 'front_right', 'rear_left', 'rear_right'];
    for (const leg of legs) {
      const rig = legRefs.current[leg];
      const hipCfg: JointConfig = jointConfigMap[rig.hipId];
      const kneeCfg: JointConfig = jointConfigMap[rig.kneeId];

      const hipServoDeg = angles[rig.hipId];
      const kneeServoDeg = angles[rig.kneeId];

      const hipLogicalDeg = servoToLogicalAngle(hipServoDeg, dims.standHipDeg, hipCfg);
      const kneeLogicalDeg = servoToLogicalAngle(kneeServoDeg, dims.standKneeDeg, kneeCfg);

      if (rig.hipGroup) {
        rig.hipGroup.rotation.x = hipLogicalDeg * DEG2RAD;
      }
      if (rig.kneeGroup) {
        rig.kneeGroup.rotation.x = kneeLogicalDeg * DEG2RAD;
      }
      if (rig.hipBadge) {
        const active = selectedJoint === rig.hipId || highlightedJoint === rig.hipId;
        const label = `${jointConfigMap[rig.hipId].shortLabel} ${hipServoDeg.toFixed(0)}°`;
        const key = `${label}|${active}`;
        if (rig.hipBadge.lastText !== key) {
          drawBadgeCanvas(rig.hipBadge.ctx, 256, 64, label, active);
          rig.hipBadge.texture.needsUpdate = true;
          rig.hipBadge.lastText = key;
        }
      }
      if (rig.kneeBadge) {
        const active = selectedJoint === rig.kneeId || highlightedJoint === rig.kneeId;
        const label = `${jointConfigMap[rig.kneeId].shortLabel} ${kneeServoDeg.toFixed(0)}°`;
        const key = `${label}|${active}`;
        if (rig.kneeBadge.lastText !== key) {
          drawBadgeCanvas(rig.kneeBadge.ctx, 256, 64, label, active);
          rig.kneeBadge.texture.needsUpdate = true;
          rig.kneeBadge.lastText = key;
        }
      }
      if (rig.footRing) {
        const contact = pose.footContact[leg];
        rig.footRing.visible = showJointAngles || !contact;
      }
    }
  });

  const legDefinitions: Array<{
    leg: LegId;
    hipId: JointId;
    kneeId: JointId;
    sideSign: 1 | -1; // +1 = left (+X), -1 = right (-X)
    zSign: 1 | -1; // +1 = front (+Z), -1 = rear (-Z)
  }> = [
    { leg: 'front_left', hipId: 'front_left_hip', kneeId: 'front_left_knee', sideSign: 1, zSign: 1 },
    { leg: 'front_right', hipId: 'front_right_hip', kneeId: 'front_right_knee', sideSign: -1, zSign: 1 },
    { leg: 'rear_left', hipId: 'rear_left_hip', kneeId: 'rear_left_knee', sideSign: 1, zSign: -1 },
    { leg: 'rear_right', hipId: 'rear_right_hip', kneeId: 'rear_right_knee', sideSign: -1, zSign: -1 },
  ];

  const isActiveJoint = (id: JointId) => selectedJoint === id || highlightedJoint === id;

  const frontZ = dims.hipSpacingZ * 0.5;
  const rearZ = -dims.hipSpacingZ * 0.5;
  const hipX = dims.hipSpacingX * 0.5;

  return (
    <group name="kinetic8_quadruped">
      <group ref={bodyGroupRef} position={[0, dims.neutralBodyHeight, 0]}>
        {/* ================= CENTRAL DARK CHARCOAL ELECTRONICS BAY ================= */}
        <mesh geometry={geos.coreBay} material={materials.graphite} castShadow receiveShadow />

        {/* Raised beveled top battery/ESP32 cover lid */}
        <mesh
          geometry={geos.topLid}
          material={materials.darkTrim}
          position={[0, geos.bayHeight * 0.5 + 0.036, 0]}
          castShadow
          receiveShadow
        />

        {/* Side horizontal structural rib rails (signature detail on `dog main body*`) */}
        <mesh
          geometry={geos.sideRib}
          material={materials.darkTrim}
          position={[geos.bayWidth * 0.5 + 0.025, 0.04, 0]}
          castShadow
        />
        <mesh
          geometry={geos.sideRib}
          material={materials.darkTrim}
          position={[-(geos.bayWidth * 0.5 + 0.025), 0.04, 0]}
          castShadow
        />

        {/* Lower subtle belly tray */}
        <mesh position={[0, -(geos.bayHeight * 0.5 + 0.04), 0]} castShadow receiveShadow material={materials.darkTrim}>
          <boxGeometry args={[geos.bayWidth * 0.68, 0.08, geos.halfBayLen * 1.5]} />
        </mesh>

        {/* ================= FRONT CREAM SHOULDER BLOCK ================= */}
        <group position={[0, 0.02, frontZ - 0.16]}>
          <mesh geometry={geos.shoulderBlock} material={materials.cream} castShadow receiveShadow />
          {/* Rear-edge subtle collar chamfer */}
          <mesh position={[0, geos.shoulderHeight * 0.5 + 0.015, -0.05]} material={materials.darkTrim} castShadow>
            <boxGeometry args={[geos.shoulderWidth * 0.48, 0.024, 0.09]} />
          </mesh>
        </group>

        {/* ================= REAR CREAM HIP BLOCK ================= */}
        <group position={[0, 0.04, rearZ + 0.16]}>
          <mesh geometry={geos.shoulderBlock} material={materials.cream} castShadow receiveShadow />
          {/* Small dark rectangular rear deck plate / switch hatch */}
          <mesh
            geometry={geos.rearHatch}
            material={materials.darkTrim}
            position={[0, geos.shoulderHeight * 0.5 + 0.04, 0.04]}
            castShadow
          />
          <mesh position={[0, geos.shoulderHeight * 0.5 + 0.068, 0.04]} material={materials.bronze}>
            <boxGeometry args={[geos.shoulderWidth * 0.16, 0.012, 0.06]} />
          </mesh>
        </group>

        {/* ================= HEAD & SNOUT ASSEMBLY ================= */}
        <group position={[0, 0.01, frontZ + 0.11]}>
          {/* Cream rounded-trapezoid snout */}
          <mesh geometry={geos.head} material={materials.cream} castShadow receiveShadow />

          {/* Symmetrical cream droop ear lobes mounted cleanly proud of both head cheeks */}
          <mesh
            geometry={geos.ear}
            material={materials.cream}
            position={[dims.bodyWidth * 0.31 + 0.068, 0.03, 0.11]}
            rotation={[0.06, 0, -0.08]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={geos.ear}
            material={materials.cream}
            position={[-(dims.bodyWidth * 0.31 + 0.068), 0.03, 0.11]}
            rotation={[0.06, 0, 0.08]}
            castShadow
            receiveShadow
          />

          {/* Subtle dark charcoal ear seam crease where ears tuck behind forehead */}
          <mesh position={[dims.bodyWidth * 0.31 + 0.048, 0.03, 0.08]} material={materials.darkTrim}>
            <boxGeometry args={[0.014, 0.24, 0.16]} />
          </mesh>
          <mesh position={[-(dims.bodyWidth * 0.31 + 0.048), 0.03, 0.08]} material={materials.darkTrim}>
            <boxGeometry args={[0.014, 0.24, 0.16]} />
          </mesh>

          {/* Flush dark charcoal upper forehead strap (follows 13° downward snout slope) */}
          <group position={[0, 0.285, 0.31]} rotation={[0.23, 0, 0]}>
            <mesh material={materials.graphite} castShadow receiveShadow>
              <boxGeometry args={[0.21, 0.026, 0.27]} />
            </mesh>
            {/* Rounded triangular nose/sensor notch on the forehead strip */}
            <mesh
              geometry={geos.browNotch}
              material={materials.darkTrim}
              position={[0, 0.016, 0.03]}
              rotation={[-Math.PI / 2, 0, 0]}
            />
          </group>

          {/* Flush dark charcoal lower brow plate hugging the front chamfer slope (~46°) */}
          <group position={[0, 0.20, 0.505]} rotation={[0.78, 0, 0]}>
            <mesh material={materials.graphite} castShadow receiveShadow>
              <boxGeometry args={[0.21, 0.026, 0.21]} />
            </mesh>
          </group>

          {/* Protruding cylindrical snout sensor / camera bezel */}
          <group position={[0, -0.025, 0.56]} rotation={[Math.PI / 2, 0, 0]}>
            {/* Outer cream collar */}
            <mesh material={materials.cream} castShadow>
              <cylinderGeometry args={[0.105, 0.115, 0.10, 36]} />
            </mesh>
            {/* Graphite inner lens housing */}
            <mesh material={materials.graphite} position={[0, 0.042, 0]} castShadow>
              <cylinderGeometry args={[0.088, 0.092, 0.055, 36]} />
            </mesh>
            {/* Coaxial metallic lens rim ring (rotated Math.PI/2 around X to lie in XZ plane!) */}
            <mesh material={materials.bronze} position={[0, 0.07, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.072, 0.008, 12, 36]} />
            </mesh>
            {/* Recessed dark optical glass */}
            <mesh material={materials.lensGlass} position={[0, 0.06, 0]}>
              <cylinderGeometry args={[0.066, 0.066, 0.02, 32]} />
            </mesh>
            {/* Subtle status pinhole LED (amber normal / crimson on E-Stop) */}
            <mesh position={[0, 0.071, 0]}>
              <sphereGeometry args={[0.014, 14, 14]} />
              <meshStandardMaterial
                ref={eyeLedRef}
                color="#f7c980"
                emissive="#e29d43"
                emissiveIntensity={1.1}
                roughness={0.2}
              />
            </mesh>
          </group>
        </group>

        {/* ================= FOUR 2-DOF ARTICULATED LEGS (8 SERVOS TOTAL) ================= */}
        {legDefinitions.map(({ leg, hipId, kneeId, sideSign, zSign }) => {
          const hipActive = isActiveJoint(hipId);
          const kneeActive = isActiveJoint(kneeId);
          const hipCfg = jointConfigMap[hipId];
          const kneeCfg = jointConfigMap[kneeId];

          return (
            <group
              key={leg}
              name={`leg_${leg}`}
              position={[sideSign * hipX, 0.01, zSign * frontZ]}
            >
              {/* Stationary inner hip mount flange connecting to cream torso block */}
              <mesh
                position={[-sideSign * 0.14, 0, 0]}
                rotation={[0, 0, Math.PI / 2]}
                material={materials.darkTrim}
                castShadow
              >
                <cylinderGeometry args={[0.20, 0.21, 0.22, 32]} />
              </mesh>

              {/* Stationary Hip Servo Angle Sprite (zero DOM portals -> zero React 19 removeChild errors) */}
              <JointBadgeSprite
                position={[sideSign * 0.24, 0.39, 0.04]}
                shortLabel={hipCfg.shortLabel}
                visible={showJointAngles || hipActive}
                active={hipActive}
                onRegister={(ctrl) => {
                  legRefs.current[leg].hipBadge = ctrl;
                }}
              />

              {/* Rotating Hip Joint Group (Servo 1 of leg) */}
              <group
                ref={(el) => {
                  legRefs.current[leg].hipGroup = el;
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectJoint?.(hipId);
                }}
              >
                {/* Cream upper-leg circular servo drum housing */}
                <mesh
                  position={[0, 0, 0]}
                  rotation={[0, 0, Math.PI / 2]}
                  material={hipActive ? materials.highlight : materials.cream}
                  castShadow
                  receiveShadow
                >
                  <cylinderGeometry args={[0.265, 0.265, 0.175, 40]} />
                </mesh>

                {/* Dark charcoal circular servo horn center cap (iconic CAD look!) */}
                <mesh
                  position={[sideSign * 0.095, 0, 0]}
                  rotation={[0, 0, Math.PI / 2]}
                  material={materials.graphite}
                  castShadow
                >
                  <cylinderGeometry args={[0.175, 0.175, 0.032, 36]} />
                </mesh>

                {/* Subtle chamfer rim ring around hip servo disc */}
                <mesh
                  position={[sideSign * 0.096, 0, 0]}
                  rotation={[0, Math.PI / 2, 0]}
                  material={hipActive ? materials.highlight : materials.bronze}
                >
                  <torusGeometry args={[0.18, hipActive ? 0.018 : 0.008, 12, 36]} />
                </mesh>

                {/* Tapered cream upper-leg linkage (thigh) */}
                <mesh
                  geometry={geos.thigh}
                  material={materials.cream}
                  position={[0, 0, 0]}
                  castShadow
                  receiveShadow
                />

                {/* Knee pivot pin ring visible on outer tip of cream thigh */}
                <mesh
                  position={[sideSign * 0.095, -dims.thighLength, 0]}
                  rotation={[0, 0, Math.PI / 2]}
                  material={kneeActive ? materials.highlight : materials.darkTrim}
                  castShadow
                >
                  <cylinderGeometry args={[0.072, 0.072, 0.035, 28]} />
                </mesh>
                <mesh
                  position={[sideSign * 0.114, -dims.thighLength, 0]}
                  rotation={[0, Math.PI / 2, 0]}
                  material={kneeActive ? materials.highlight : materials.bronze}
                >
                  <torusGeometry args={[0.072, kneeActive ? 0.015 : 0.007, 10, 28]} />
                </mesh>

                {/* Knee servo pivot ring sits above; knee badge sprite lives in knee group */}

                {/* Inboard Rotating Knee Joint Group (Servo 2 of leg) */}
                <group
                  ref={(el) => {
                    legRefs.current[leg].kneeGroup = el;
                  }}
                  position={[-sideSign * 0.115, -dims.thighLength, 0]}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectJoint?.(kneeId);
                  }}
                >
                  {/* Knee pivot bearing shaft joining cream thigh to inboard shin */}
                  <mesh
                    position={[sideSign * 0.055, 0, 0]}
                    rotation={[0, 0, Math.PI / 2]}
                    material={kneeActive ? materials.highlight : materials.darkTrim}
                  >
                    <cylinderGeometry args={[0.052, 0.052, 0.14, 24]} />
                  </mesh>

                  {/* Slotted dark charcoal lower-leg linkage bar (shin) */}
                  <mesh
                    geometry={geos.shin}
                    material={kneeActive ? materials.highlight : materials.shinMat}
                    castShadow
                    receiveShadow
                  />

                  {/* Solid cylindrical roller/puck foot (wider than shin bar) */}
                  <group position={[0, -dims.shinLength, 0]}>
                    <mesh
                      rotation={[0, 0, Math.PI / 2]}
                      material={materials.graphite}
                      castShadow
                      receiveShadow
                    >
                      <cylinderGeometry
                        args={[dims.footRadius, dims.footRadius, dims.footWidth, 32]}
                      />
                    </mesh>
                    {/* End-cap rings for mechanical realism */}
                    <mesh
                      position={[dims.footWidth * 0.51, 0, 0]}
                      rotation={[0, Math.PI / 2, 0]}
                      material={materials.bronze}
                    >
                      <torusGeometry args={[dims.footRadius * 0.62, 0.007, 8, 24]} />
                    </mesh>
                    <mesh
                      position={[-dims.footWidth * 0.51, 0, 0]}
                      rotation={[0, Math.PI / 2, 0]}
                      material={materials.bronze}
                    >
                      <torusGeometry args={[dims.footRadius * 0.62, 0.007, 8, 24]} />
                    </mesh>
                    {/* Contact / swing halo indicator */}
                    <mesh
                      ref={(el) => {
                        legRefs.current[leg].footRing = el;
                      }}
                      position={[0, -dims.footRadius + 0.01, 0]}
                      rotation={[-Math.PI / 2, 0, 0]}
                      visible={false}
                    >
                      <ringGeometry args={[dims.footRadius * 0.85, dims.footRadius * 1.18, 28]} />
                      <meshBasicMaterial color="#e29d43" transparent opacity={0.45} side={THREE.DoubleSide} />
                    </mesh>
                  </group>

                  {/* WebGL Sprite live angle badge on knee (zero DOM portals) */}
                  <JointBadgeSprite
                    position={[sideSign * 0.34, -0.02, -0.14]}
                    shortLabel={kneeCfg.shortLabel}
                    visible={showJointAngles || kneeActive}
                    active={kneeActive}
                    onRegister={(ctrl) => {
                      legRefs.current[leg].kneeBadge = ctrl;
                    }}
                  />
                </group>
              </group>
            </group>
          );
        })}
      </group>
    </group>
  );
};

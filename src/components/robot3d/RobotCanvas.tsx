import React, { useEffect, useRef, Component, type ErrorInfo, type ReactNode } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Grid, Lightformer, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { CameraPreset } from '@/types/robot';
import { useRobotStore } from '@/store/useRobotStore';
import { useThemeStore } from '@/store/useThemeStore';
import { QuadrupedModel } from './QuadrupedModel';
import { CustomCadModel } from './CustomCadModel';

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  perspective: { pos: [3.2, 2.05, 3.25], target: [0, 0.92, 0.12] },
  front: { pos: [0, 1.15, 4.3], target: [0, 0.95, 0] },
  side: { pos: [4.3, 1.15, 0.05], target: [0, 0.95, 0.05] },
  top: { pos: [0.05, 8.4, 0.35], target: [0, 0.75, 0.15] },
};

const CameraRig: React.FC<{
  preset: CameraPreset;
  resetTick: number;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}> = ({ preset, resetTick, controlsRef }) => {
  const { camera } = useThree();
  const animatingRef = useRef(false);
  const goalPos = useRef(new THREE.Vector3(...CAMERA_PRESETS[preset].pos));
  const goalTarget = useRef(new THREE.Vector3(...CAMERA_PRESETS[preset].target));

  useEffect(() => {
    const p = CAMERA_PRESETS[preset];
    goalPos.current.set(...p.pos);
    goalTarget.current.set(...p.target);
    animatingRef.current = true;
  }, [preset, resetTick]);

  useFrame((_, delta) => {
    if (!animatingRef.current || !controlsRef.current) return;
    const t = 1 - Math.exp(-Math.min(delta, 0.05) * 6.5);
    camera.position.lerp(goalPos.current, t);
    controlsRef.current.target.lerp(goalTarget.current, t);
    controlsRef.current.update();
    if (camera.position.distanceTo(goalPos.current) < 0.02) {
      animatingRef.current = false;
    }
  });

  return null;
};

interface CanvasErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class CanvasErrorBoundary extends Component<{ children: ReactNode }, CanvasErrorBoundaryState> {
  state: CanvasErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): CanvasErrorBoundaryState {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('3D Canvas error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 text-center">
          <p className="font-display text-lg font-semibold">3D Viewport Unavailable</p>
          <p className="mt-2 max-w-md text-sm text-[var(--text-secondary)]">
            WebGL failed to initialize ({this.state.message || 'context error'}). Servo control,
            WebSocket commands, and calibration remain fully functional.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

interface RobotCanvasProps {
  compact?: boolean;
  entranceAnimate?: boolean;
  overridePreset?: CameraPreset;
  className?: string;
}

export const RobotCanvas: React.FC<RobotCanvasProps> = ({
  compact = false,
  entranceAnimate = true,
  overridePreset,
  className = '',
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const theme = useThemeStore((s) => s.theme);
  const config = useRobotStore((s) => s.config);
  const selectedJoint = useRobotStore((s) => s.selectedJoint);
  const highlightedJoint = useRobotStore((s) => s.highlightedJoint);
  const setSelectedJoint = useRobotStore((s) => s.setSelectedJoint);
  const cameraPreset = useRobotStore((s) => s.cameraPreset);
  const cameraResetTick = useRobotStore((s) => s.cameraResetTick);
  const showGrid = useRobotStore((s) => s.showGrid);
  const showJointAngles = useRobotStore((s) => s.showJointAngles);
  const estopActive = useRobotStore((s) => s.estopActive);
  const customCad = useRobotStore((s) => s.customCad);
  const pushToast = useRobotStore((s) => s.pushToast);

  const activePreset = overridePreset ?? cameraPreset;
  const isDark = theme === 'dark';

  return (
    <div className={`relative h-full w-full overflow-hidden ${className}`}>
      <CanvasErrorBoundary>
        <Canvas
          shadows="percentage"
          dpr={[1, 2]}
          camera={{ position: CAMERA_PRESETS[activePreset].pos, fov: compact ? 38 : 35, near: 0.1, far: 80 }}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: isDark ? 1.12 : 1.04,
          }}
          onPointerMissed={() => setSelectedJoint(null)}
        >
          {/* Offline-safe procedural studio environment (zero external HDR network fetches) */}
          <Environment resolution={256} frames={1} environmentIntensity={isDark ? 0.65 : 0.78}>
            <Lightformer
              form="rect"
              intensity={isDark ? 2.6 : 2.2}
              color="#fff4e0"
              scale={[10, 4, 1]}
              position={[0, 6, 4]}
              rotation={[Math.PI / 3, 0, 0]}
            />
            <Lightformer
              form="ring"
              intensity={isDark ? 1.4 : 1.1}
              color="#e0c092"
              scale={6}
              position={[-6, 3, -3]}
              rotation={[0, Math.PI / 3, 0]}
            />
            <Lightformer
              form="rect"
              intensity={isDark ? 0.9 : 1.2}
              color={isDark ? '#c98e40' : '#f4e6ce'}
              scale={[6, 6, 1]}
              position={[6, 2, 2]}
              rotation={[0, -Math.PI / 2, 0]}
            />
          </Environment>

          {/* Calibrated 3-point warm studio lighting */}
          <ambientLight intensity={isDark ? 0.34 : 0.58} color="#f9f2e4" />
          <hemisphereLight
            color={isDark ? '#fff0d6' : '#fffdf8'}
            groundColor={isDark ? '#1a1612' : '#c6b497'}
            intensity={isDark ? 0.5 : 0.75}
          />
          <directionalLight
            position={[4.5, 6.2, 4.2]}
            intensity={isDark ? 2.15 : 1.85}
            color="#fff3dc"
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-camera-left={-3.6}
            shadow-camera-right={3.6}
            shadow-camera-top={3.6}
            shadow-camera-bottom={-3.6}
            shadow-bias={-0.0003}
            shadow-normalBias={0.02}
          />
          <directionalLight position={[-4.5, 2.8, -3.5]} intensity={isDark ? 0.85 : 0.55} color="#d4a25e" />

          {/* Robot: procedural CAD-faithful dog OR user-imported custom CAD mesh */}
          {customCad.url && customCad.format && customCad.visible ? (
            <CustomCadModel
              url={customCad.url}
              format={customCad.format}
              scale={customCad.scale}
              onError={(msg) => pushToast('CAD import error', msg, 'error')}
            />
          ) : (
            <QuadrupedModel
              config={config}
              theme={theme}
              selectedJoint={selectedJoint}
              highlightedJoint={highlightedJoint}
              showJointAngles={compact ? false : showJointAngles}
              estopActive={estopActive}
              entranceAnimate={entranceAnimate}
              onSelectJoint={(id) => setSelectedJoint(id === selectedJoint ? null : id)}
            />
          )}

          {/* Ground Grid & Soft Contact Shadows */}
          {showGrid && (
            <Grid
              position={[0, 0.002, 0]}
              args={[18, 18]}
              cellSize={0.5}
              cellThickness={0.5}
              cellColor={isDark ? '#3a342c' : '#c4b197'}
              sectionSize={2.0}
              sectionThickness={1.0}
              sectionColor={isDark ? '#a87c45' : '#967144'}
              fadeDistance={16}
              fadeStrength={1.6}
              infiniteGrid
            />
          )}

          <ContactShadows
            position={[0, 0.001, 0]}
            opacity={isDark ? 0.55 : 0.34}
            scale={7}
            blur={2.1}
            far={3.2}
            color={isDark ? '#050506' : '#4a3a26'}
          />

          <OrbitControls
            ref={controlsRef}
            makeDefault
            enableDamping
            dampingFactor={0.07}
            minDistance={1.6}
            maxDistance={9.5}
            maxPolarAngle={Math.PI / 2 - 0.03}
            target={CAMERA_PRESETS[activePreset].target}
          />

          <CameraRig preset={activePreset} resetTick={cameraResetTick} controlsRef={controlsRef} />
        </Canvas>
      </CanvasErrorBoundary>
    </div>
  );
};

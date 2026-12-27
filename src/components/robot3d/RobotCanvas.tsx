import React, { useEffect, useRef, Component, type ErrorInfo, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls as ThreeOrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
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

/**
 * Generates an offline procedural studio PMREM environment map directly with Three.js,
 * eliminating heavy external HDR/drei dependencies while giving realistic metallic reflections.
 */
const StudioEnvironment: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(isDark ? '#12100d' : '#efe7da');

    // Warm overhead softbox
    const topPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 5),
      new THREE.MeshBasicMaterial({ color: isDark ? '#fff0d6' : '#fffaf0', side: THREE.DoubleSide }),
    );
    topPanel.position.set(0, 6, 3);
    topPanel.rotation.x = Math.PI / 2.4;
    envScene.add(topPanel);

    // Champagne rim light
    const rimPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 6),
      new THREE.MeshBasicMaterial({ color: '#e0c092', side: THREE.DoubleSide }),
    );
    rimPanel.position.set(-6, 3, -3);
    rimPanel.lookAt(0, 0, 0);
    envScene.add(rimPanel);

    // Warm amber side fill
    const fillPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(7, 6),
      new THREE.MeshBasicMaterial({ color: isDark ? '#c98e40' : '#f4e6ce', side: THREE.DoubleSide }),
    );
    fillPanel.position.set(6, 2, 2);
    fillPanel.lookAt(0, 0, 0);
    envScene.add(fillPanel);

    const rt = pmrem.fromScene(envScene, 0.04);
    scene.environment = rt.texture;
    if ('environmentIntensity' in scene) {
      (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = isDark ? 0.65 : 0.78;
    }

    return () => {
      scene.environment = null;
      rt.dispose();
      pmrem.dispose();
      topPanel.geometry.dispose();
      (topPanel.material as THREE.Material).dispose();
      rimPanel.geometry.dispose();
      (rimPanel.material as THREE.Material).dispose();
      fillPanel.geometry.dispose();
      (fillPanel.material as THREE.Material).dispose();
    };
  }, [gl, scene, isDark]);

  return null;
};

const CameraRig: React.FC<{
  preset: CameraPreset;
  resetTick: number;
}> = ({ preset, resetTick }) => {
  const { camera, gl } = useThree();
  const controlsRef = useRef<ThreeOrbitControls | null>(null);
  const animatingRef = useRef(false);
  const goalPos = useRef(new THREE.Vector3(...CAMERA_PRESETS[preset].pos));
  const goalTarget = useRef(new THREE.Vector3(...CAMERA_PRESETS[preset].target));

  useEffect(() => {
    const controls = new ThreeOrbitControls(camera, gl.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.6;
    controls.maxDistance = 9.5;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.target.set(...CAMERA_PRESETS[preset].target);
    controls.update();
    controlsRef.current = controls;
    return () => {
      controls.dispose();
      controlsRef.current = null;
    };
  }, [camera, gl]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const p = CAMERA_PRESETS[preset];
    goalPos.current.set(...p.pos);
    goalTarget.current.set(...p.target);
    animatingRef.current = true;
  }, [preset, resetTick]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (animatingRef.current) {
      const t = 1 - Math.exp(-Math.min(delta, 0.05) * 6.5);
      camera.position.lerp(goalPos.current, t);
      controls.target.lerp(goalTarget.current, t);
      if (camera.position.distanceTo(goalPos.current) < 0.02) {
        animatingRef.current = false;
      }
    }
    controls.update();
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
          <StudioEnvironment isDark={isDark} />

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
            shadow-mapSize={[1024, 1024]}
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

          {/* Ground Grid & Real-Time Cast Shadow Floor */}
          {showGrid && (
            <group position={[0, 0.002, 0]}>
              <gridHelper
                args={[24, 48, isDark ? '#4a3d2b' : '#b8a080', isDark ? '#27231e' : '#ddd1be']}
              />
              <gridHelper
                position={[0, 0.001, 0]}
                args={[24, 12, isDark ? '#9c733d' : '#967144', isDark ? '#6f5330' : '#bfa786']}
              />
            </group>
          )}

          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]} receiveShadow>
            <planeGeometry args={[14, 14]} />
            <shadowMaterial
              transparent
              opacity={isDark ? 0.42 : 0.24}
              color={isDark ? '#050506' : '#4a3a26'}
            />
          </mesh>

          <CameraRig preset={activePreset} resetTick={cameraResetTick} />
        </Canvas>
      </CanvasErrorBoundary>
    </div>
  );
};

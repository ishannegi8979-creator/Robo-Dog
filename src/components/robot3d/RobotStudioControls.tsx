import React, { useRef } from 'react';
import {
  Box,
  Grid3x3,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  RotateCcw,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import type { CameraPreset } from '@/types/robot';
import { useRobotStore } from '@/store/useRobotStore';
import { cn } from '@/lib/utils';

interface RobotStudioControlsProps {
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

const PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'perspective', label: '3D' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
  { id: 'top', label: 'Top' },
];

export const RobotStudioControls: React.FC<RobotStudioControlsProps> = ({
  isFullscreen,
  onToggleFullscreen,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraPreset = useRobotStore((s) => s.cameraPreset);
  const setCameraPreset = useRobotStore((s) => s.setCameraPreset);
  const triggerCameraReset = useRobotStore((s) => s.triggerCameraReset);
  const showGrid = useRobotStore((s) => s.showGrid);
  const setShowGrid = useRobotStore((s) => s.setShowGrid);
  const showJointAngles = useRobotStore((s) => s.showJointAngles);
  const setShowJointAngles = useRobotStore((s) => s.setShowJointAngles);
  const showCadReference = useRobotStore((s) => s.showCadReference);
  const setShowCadReference = useRobotStore((s) => s.setShowCadReference);
  const customCad = useRobotStore((s) => s.customCad);
  const setCustomCad = useRobotStore((s) => s.setCustomCad);
  const pushToast = useRobotStore((s) => s.pushToast);

  const handleFile = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext === 'step' || ext === 'stp') {
      pushToast(
        'Convert STEP to GLB/STL',
        'Browser CAD import supports .glb, .gltf, .obj, and .stl. Export your Fusion 360 "dog main body" to .glb or .stl first.',
        'warning',
      );
      ev.target.value = '';
      return;
    }
    if (ext !== 'glb' && ext !== 'gltf' && ext !== 'obj' && ext !== 'stl') {
      pushToast('Unsupported CAD format', 'Choose a .glb, .gltf, .obj, or .stl file.', 'error');
      ev.target.value = '';
      return;
    }
    const url = URL.createObjectURL(file);
    setCustomCad({ url, fileName: file.name, format: ext, visible: true, scale: 1 });
    pushToast('Custom CAD loaded', `${file.name} rendered in viewport.`, 'success');
    ev.target.value = '';
  };

  return (
    <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2">
      {/* Camera views */}
      <div className="glass-subtle flex items-center gap-1 rounded-xl p-1">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setCameraPreset(p.id)}
            className={cn(
              'rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all',
              cameraPreset === p.id
                ? 'bg-[var(--accent-amber)] text-[#111] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5',
            )}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          onClick={triggerCameraReset}
          title="Reset camera"
          className="ml-0.5 rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-white/5 hover:text-[var(--text-primary)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Viewport toggles & CAD import */}
      <div className="glass-subtle flex flex-wrap items-center gap-1 rounded-xl p-1">
        <button
          type="button"
          onClick={() => setShowGrid(!showGrid)}
          className={cn(
            'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition',
            showGrid
              ? 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
        >
          <Grid3x3 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Grid</span>
        </button>

        <button
          type="button"
          onClick={() => setShowJointAngles(!showJointAngles)}
          className={cn(
            'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition',
            showJointAngles
              ? 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
        >
          <Tag className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Angles</span>
        </button>

        <button
          type="button"
          onClick={() => setShowCadReference(!showCadReference)}
          className={cn(
            'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition',
            showCadReference
              ? 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
        >
          <ImageIcon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Ref CAD</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".glb,.gltf,.obj,.stl,.step,.stp"
          className="hidden"
          onChange={handleFile}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Import GLB, GLTF, OBJ, or STL"
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-white/5 hover:text-[var(--text-primary)]"
        >
          <Upload className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Import CAD</span>
        </button>

        {customCad.url && (
          <button
            type="button"
            onClick={() => setCustomCad({ url: null, fileName: null, format: null, visible: false })}
            title={`Remove ${customCad.fileName ?? 'custom CAD'}`}
            className="flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-1.5 text-[11px] font-medium text-[var(--accent-amber)] hover:bg-amber-500/25"
          >
            <Box className="h-3 w-3" />
            <span className="max-w-[90px] truncate">{customCad.fileName}</span>
            <X className="h-3 w-3" />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-white/5 hover:text-[var(--text-primary)]"
        >
          {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
};

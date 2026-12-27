export * from '../../shared/protocol-types';

export type PageId =
  | 'home'
  | 'dashboard'
  | 'studio'
  | 'movement'
  | 'servos'
  | 'connection'
  | 'calibration'
  | 'diagnostics'
  | 'history'
  | 'reviews'
  | 'settings';

export type CameraPreset = 'perspective' | 'front' | 'side' | 'top';

export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'authenticating'
  | 'connected'
  | 'reconnecting'
  | 'error';

export type ThemeMode = 'dark' | 'light';

export type ParticleDensity = 'off' | 'low' | 'medium';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'info' | 'success' | 'warning' | 'error';
  createdAt: number;
}

export interface TelemetrySample {
  timestamp: number;
  latencyMs: number | null;
  wifiRssi: number | null;
  batteryVoltage: number | null;
  batteryPercent: number | null;
  uptimeMs: number;
  source: 'esp32' | 'simulation';
}

export interface JointRuntimeState {
  commandedAngle: number;
  confirmedAngle: number | null;
  lastAckAt: number | null;
  lastError: string | null;
  moving: boolean;
}

export interface ReviewItem {
  id: string;
  username: string;
  rating: number;
  title: string;
  message: string;
  created_at: string;
  verified_user: boolean;
  source_backend: 'express-sqlite' | 'supabase';
}

export interface ReviewSummary {
  total: number;
  average: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  role: 'operator' | 'viewer';
}

export interface CustomCadState {
  url: string | null;
  fileName: string | null;
  format: 'glb' | 'gltf' | 'obj' | 'stl' | null;
  scale: number;
  visible: boolean;
}

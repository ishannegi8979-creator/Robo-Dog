import { create } from 'zustand';
import type { ParticleDensity, ThemeMode } from '@/types/robot';

const THEME_KEY = 'kinetic8_theme_v1';
const MOTION_KEY = 'kinetic8_reduced_motion_v1';
const PARTICLES_KEY = 'kinetic8_particles_v1';

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

function readInitialReducedMotion(): boolean {
  try {
    const saved = localStorage.getItem(MOTION_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
}

function readInitialParticles(): ParticleDensity {
  try {
    const saved = localStorage.getItem(PARTICLES_KEY);
    if (saved === 'off' || saved === 'low' || saved === 'medium') return saved;
  } catch {
    // ignore
  }
  return 'low';
}

function applyThemeToDom(theme: ThemeMode, reducedMotion: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') root.classList.add('dark');
  else root.classList.remove('dark');

  if (reducedMotion) root.classList.add('reduced-motion');
  else root.classList.remove('reduced-motion');
}

interface ThemeStore {
  theme: ThemeMode;
  snowBurstId: number;
  reducedMotion: boolean;
  particles: ParticleDensity;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setReducedMotion: (val: boolean) => void;
  setParticles: (density: ParticleDensity) => void;
  hydrateDom: () => void;
}

const initialTheme = readInitialTheme();
const initialMotion = readInitialReducedMotion();
const initialParticles = readInitialParticles();
applyThemeToDom(initialTheme, initialMotion);

export const useThemeStore = create<ThemeStore>((set, get) => ({
  theme: initialTheme,
  snowBurstId: 0,
  reducedMotion: initialMotion,
  particles: initialParticles,
  setTheme: (theme) => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
    applyThemeToDom(theme, get().reducedMotion);
    set((s) => ({ theme, snowBurstId: s.snowBurstId + 1 }));
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },
  setReducedMotion: (reducedMotion) => {
    try {
      localStorage.setItem(MOTION_KEY, String(reducedMotion));
    } catch {
      // ignore
    }
    applyThemeToDom(get().theme, reducedMotion);
    set({ reducedMotion });
  },
  setParticles: (particles) => {
    try {
      localStorage.setItem(PARTICLES_KEY, particles);
    } catch {
      // ignore
    }
    set({ particles });
  },
  hydrateDom: () => {
    applyThemeToDom(get().theme, get().reducedMotion);
  },
}));

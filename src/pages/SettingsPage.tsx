import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { ParticleDensity } from '@/types/robot';
import { useThemeStore } from '@/store/useThemeStore';
import { useRobotStore } from '@/store/useRobotStore';
import { getApiBaseUrl, setApiBaseUrl } from '@/lib/api';
import { GlassCard, SectionHeader } from '@/components/ui/GlassCard';
import { SnowGlobeToggle } from '@/components/theme/SnowGlobeToggle';
import { MetallicButton } from '@/components/effects/MotionPrimitives';
import { cn } from '@/lib/utils';

export const SettingsPage: React.FC = () => {
  const theme = useThemeStore((s) => s.theme);
  const reducedMotion = useThemeStore((s) => s.reducedMotion);
  const setReducedMotion = useThemeStore((s) => s.setReducedMotion);
  const particles = useThemeStore((s) => s.particles);
  const setParticles = useThemeStore((s) => s.setParticles);

  const operatingMode = useRobotStore((s) => s.operatingMode);
  const setOperatingMode = useRobotStore((s) => s.setOperatingMode);
  const teamVerified = useRobotStore((s) => s.teamVerified);
  const config = useRobotStore((s) => s.config);
  const updateSafety = useRobotStore((s) => s.updateSafety);
  const resetConfigToDefaults = useRobotStore((s) => s.resetConfigToDefaults);
  const pushToast = useRobotStore((s) => s.pushToast);

  const [apiUrl, setApiUrl] = useState(getApiBaseUrl());

  return (
    <div className="space-y-6 pb-8">
      <SectionHeader
        eyebrow="Platform Preferences"
        title="Settings"
        description="Configure appearance, motion accessibility, safety interlocks, and backend endpoints. Preferences persist locally."
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Appearance & Snow Globe */}
        <GlassCard className="space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold">Theme & Snow Globe</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Transition between Obsidian Charcoal Dark Mode and Warm Ivory Light Mode.
            </p>
          </div>
          <div className="glass-subtle flex items-center justify-between rounded-2xl p-4">
            <div>
              <p className="text-sm font-semibold">
                {theme === 'dark' ? 'Obsidian Charcoal (Dark)' : 'Warm Ivory (Light)'}
              </p>
              <p className="text-xs text-[var(--text-muted)]">Click the globe to shake & switch</p>
            </div>
            <SnowGlobeToggle showLabel={false} />
          </div>

          <label className="glass-subtle flex items-center justify-between rounded-xl px-4 py-3 text-xs cursor-pointer">
            <div>
              <span className="font-medium block">Reduced Motion Accessibility</span>
              <span className="text-[11px] text-[var(--text-muted)]">
                Disables heavy CSS animations, particles, and globe shake.
              </span>
            </div>
            <input
              type="checkbox"
              checked={reducedMotion}
              onChange={(e) => setReducedMotion(e.target.checked)}
              className="h-4 w-4 accent-[#e29d43]"
            />
          </label>

          <div>
            <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
              Ambient Particle Field
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(['off', 'low', 'medium'] as ParticleDensity[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setParticles(d)}
                  className={cn(
                    'glass-subtle rounded-xl py-2 text-xs font-semibold capitalize transition cursor-pointer',
                    particles === d
                      ? 'border-[var(--accent-amber)]/60 bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
                      : 'text-[var(--text-secondary)]',
                  )}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </GlassCard>

        {/* Safety & Backend Settings */}
        <GlassCard className="space-y-4">
          <h2 className="font-display text-base font-semibold">Control Mode & Safety</h2>

          {teamVerified ? (
            <div className="grid grid-cols-2 gap-2">
              {(['simulation', 'hardware'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setOperatingMode(m)}
                  className={cn(
                    'glass-subtle rounded-xl py-2.5 text-xs font-semibold capitalize transition cursor-pointer',
                    operatingMode === m
                      ? 'border-[var(--accent-amber)]/60 bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
                      : 'text-[var(--text-secondary)]',
                  )}
                >
                  {m} Mode
                </button>
              ))}
            </div>
          ) : (
            <div className="glass-subtle rounded-xl px-4 py-3 text-xs text-[var(--text-secondary)]">
              Running in public <span className="font-semibold text-[var(--accent-amber)]">Simulation Mode</span>.
            </div>
          )}

          <label className="glass-subtle flex items-center justify-between rounded-xl px-4 py-3 text-xs cursor-pointer">
            <span>Auto-stop when tab loses focus</span>
            <input
              type="checkbox"
              checked={config.safety.autoStopOnBlur}
              onChange={(e) => updateSafety({ autoStopOnBlur: e.target.checked })}
              className="h-4 w-4 accent-[#e29d43]"
            />
          </label>

          <label className="glass-subtle flex items-center justify-between rounded-xl px-4 py-3 text-xs cursor-pointer">
            <span>Auto-stop on WebSocket disconnect</span>
            <input
              type="checkbox"
              checked={config.safety.autoStopOnDisconnect}
              onChange={(e) => updateSafety({ autoStopOnDisconnect: e.target.checked })}
              className="h-4 w-4 accent-[#e29d43]"
            />
          </label>

          <label className="glass-subtle flex items-center justify-between rounded-xl px-4 py-3 text-xs">
            <span>Command rate limit (cmd/sec)</span>
            <input
              type="number"
              min={5}
              max={60}
              value={config.safety.maxCommandsPerSecond}
              onChange={(e) =>
                updateSafety({ maxCommandsPerSecond: Number(e.target.value) || 30 })
              }
              className="robotics-input font-mono-tech w-20 rounded-lg px-2 py-1 text-right text-xs outline-none"
            />
          </label>

          <div className="border-t border-[var(--glass-border)] pt-4">
            <label className="font-mono-tech mb-1.5 block text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
              Express API Base URL (blank = Vite /api proxy)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="http://localhost:8787"
                className="robotics-input font-mono-tech flex-1 rounded-xl px-3 py-2 text-xs outline-none"
              />
              <MetallicButton
                variant="glass"
                onClick={() => {
                  setApiBaseUrl(apiUrl);
                  pushToast('API URL updated', 'Reviews and auth requests updated.', 'success');
                }}
              >
                Save
              </MetallicButton>
            </div>
          </div>

          <MetallicButton
            variant="glass"
            onClick={() => {
              resetConfigToDefaults();
              pushToast('Robot config reset', 'Restored default 8-servo calibration & geometry.', 'info');
            }}
            className="w-full"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Robot Configuration to Factory Defaults
          </MetallicButton>
        </GlassCard>
      </div>
    </div>
  );
};

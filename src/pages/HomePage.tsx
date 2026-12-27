import React, { Suspense, lazy } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  Box,
  Compass,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { useRobotStore } from '@/store/useRobotStore';
import { sendMovementCommand } from '@/hooks/useESP32Socket';
import {
  BlurReveal,
  MetallicButton,
  ShinyMetallicText,
  StatusPulse,
} from '@/components/effects/MotionPrimitives';
import { LiquidFloatCard } from '@/components/effects/LiquidFloatCard';
import { GlassCard, ModeBadge } from '@/components/ui/GlassCard';
import { ServoJointIcon } from '@/components/ui/CustomIcons';

const RobotCanvas = lazy(() =>
  import('@/components/robot3d/RobotCanvas').then((m) => ({ default: m.RobotCanvas })),
);

const QUICK_POSES = [
  { cmd: 'stand', label: 'Stand' },
  { cmd: 'forward', label: 'Trot' },
  { cmd: 'sit', label: 'Sit' },
  { cmd: 'wave', label: 'Wave' },
  { cmd: 'dance', label: 'Dance' },
] as const;

export const HomePage: React.FC = () => {
  const setActivePage = useRobotStore((s) => s.setActivePage);
  const connectionState = useRobotStore((s) => s.connectionState);
  const currentMovement = useRobotStore((s) => s.currentMovement);
  const teamVerified = useRobotStore((s) => s.teamVerified);

  const isHwConnected = teamVerified && connectionState === 'connected';

  const theoryCards = [
    {
      num: '01',
      page: 'servos' as const,
      icon: SlidersHorizontal,
      title: '8-Servo Actuator Matrix',
      tag: '4 Legs × 2 DOF',
      desc: 'Individual rotary hip and knee control with safe angle clamping, zero trim offsets, direction inversion, and clear commanded angle state.',
      delay: 0.0,
      duration: 6.4,
    },
    {
      num: '02',
      page: teamVerified ? ('connection' as const) : ('diagnostics' as const),
      icon: Activity,
      title: 'Real-Time Kinematics',
      tag: 'Analytical 2-DOF IK',
      desc: 'Planar inverse kinematics solves elbow-back hip and knee trajectories live across trot, walk, and crawl gaits while grounding stance feet cleanly.',
      delay: 0.9,
      duration: 7.4,
    },
    {
      num: '03',
      page: 'calibration' as const,
      icon: ServoJointIcon,
      title: 'Unified Joint Architecture',
      tag: 'Single Config Source',
      desc: 'One canonical 8-joint schema powers the Three.js rig, gait scheduler, and hardware packet framing so simulation and mechanics never drift apart.',
      delay: 1.7,
      duration: 6.8,
    },
    {
      num: '04',
      page: 'diagnostics' as const,
      icon: ShieldCheck,
      title: 'Multi-Layer Safety Stack',
      tag: 'E-Stop & Watchdogs',
      desc: 'Global Escape E-Stop override, focus-loss auto-stop, disconnect halt, rate limiting, and physical kill-switch interlocks built into the control loop.',
      delay: 2.4,
      duration: 7.8,
    },
  ];

  return (
    <div className="space-y-8 pb-10">
      {/* Hero section */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-stretch">
        <GlassCard strong padding="lg" className="flex flex-col justify-between xl:col-span-5">
          <div>
            <BlurReveal delay={0.02}>
              <div className="mb-5 flex flex-wrap items-center gap-2">
                <ModeBadge
                  tone={isHwConnected ? 'ok' : 'sim'}
                  icon={<StatusPulse color={isHwConnected ? 'ok' : 'sim'} />}
                  label={isHwConnected ? 'Hardware Link Active' : 'Simulation Preview'}
                />
                <ModeBadge tone="neutral" label="8-Servo Architecture" />
              </div>
            </BlurReveal>

            <BlurReveal delay={0.08}>
              <h1 className="font-display text-4xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl leading-[1.06]">
                Precision control for <br />
                <ShinyMetallicText>KINETIC-8</ShinyMetallicText>
              </h1>
            </BlurReveal>

            <BlurReveal delay={0.14}>
              <p className="mt-4 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
                A dedicated robotics workstation engineered for an 8-servo quadruped — two servos
                per leg across four articulated elbow-back linkages, unified 2-DOF inverse
                kinematics, calibrated simulation, and layered safety controls.
              </p>
            </BlurReveal>

            <BlurReveal delay={0.2}>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <MetallicButton onClick={() => setActivePage('studio')}>
                  <Box className="h-4 w-4" />
                  Launch 3D Studio
                  <ArrowRight className="h-4 w-4" />
                </MetallicButton>
                <MetallicButton variant="glass" onClick={() => setActivePage('movement')}>
                  <Compass className="h-4 w-4" />
                  Drive Robot
                </MetallicButton>
              </div>
            </BlurReveal>
          </div>

          <BlurReveal delay={0.26}>
            <div className="mt-8 grid grid-cols-3 gap-3 border-t border-[var(--glass-border)] pt-5">
              <div>
                <p className="font-display text-2xl font-bold text-[var(--text-primary)]">8</p>
                <p className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Total Servos
                </p>
              </div>
              <div>
                <p className="font-display text-2xl font-bold text-[var(--accent-amber)]">2-DOF</p>
                <p className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Hip + Knee / Leg
                </p>
              </div>
              <div>
                <p className="font-display text-2xl font-bold text-[var(--text-primary)]">10</p>
                <p className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Gaits & Poses
                </p>
              </div>
            </div>
          </BlurReveal>
        </GlassCard>

        {/* Live Interactive 3D Hero Viewport */}
        <GlassCard
          padding="none"
          className="relative min-h-[380px] overflow-hidden sm:min-h-[460px] xl:col-span-7"
        >
          <div className="pointer-events-none absolute top-4 right-4 z-10 hidden sm:block">
            <span className="glass-subtle font-mono-tech rounded-full px-3 py-1 text-[10px] text-[var(--text-muted)]">
              Drag to orbit · Scroll to zoom
            </span>
          </div>

          <div className="h-[420px] w-full sm:h-[490px]">
            <Suspense
              fallback={
                <div className="flex h-full w-full items-center justify-center text-sm text-[var(--text-muted)]">
                  Loading 3D robotics stage…
                </div>
              }
            >
              <RobotCanvas compact entranceAnimate />
            </Suspense>
          </div>

          {/* Quick pose bar overlaid bottom */}
          <div className="pointer-events-auto absolute inset-x-4 bottom-4 z-10 flex flex-wrap items-center justify-between gap-2">
            <div className="glass-panel-strong flex flex-wrap items-center gap-1 rounded-2xl p-1.5">
              {QUICK_POSES.map((p) => (
                <button
                  key={p.cmd}
                  type="button"
                  onClick={() => sendMovementCommand(p.cmd)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                    currentMovement === p.cmd
                      ? 'bg-[var(--accent-amber)] text-[#111] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-white/10 hover:text-[var(--text-primary)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setActivePage('servos')}
              className="glass-panel-strong rounded-xl px-3 py-2 text-xs font-medium text-[var(--accent-champagne)] transition hover:border-[var(--glass-border-strong)] cursor-pointer"
            >
              Inspect 8 Servos →
            </button>
          </div>
        </GlassCard>
      </div>

      {/* Liquid floating engineering theory cards */}
      <div className="grid grid-cols-1 gap-6 pt-2 md:grid-cols-2 xl:grid-cols-4">
        {theoryCards.map((item, idx) => {
          const Icon = item.icon;
          return (
            <motion.div
              key={item.title}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.48, delay: 0.1 + idx * 0.08, ease: [0.22, 1, 0.36, 1] }}
              className="h-full"
            >
              <LiquidFloatCard
                floatDelay={item.delay}
                floatDuration={item.duration}
                onClick={() => setActivePage(item.page)}
                className="flex min-h-[248px] flex-col justify-between p-6 cursor-pointer"
              >
                <div>
                  <div className="mb-5 flex items-center justify-between">
                    <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--accent-amber)]/30 bg-[var(--accent-amber-soft)] text-[var(--accent-amber)] shadow-[0_8px_22px_-8px_rgba(226,157,67,0.45)]">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="font-mono-tech text-[11px] font-semibold tracking-[0.2em] text-[var(--text-muted)]">
                      {item.num}
                    </span>
                  </div>

                  <p className="font-mono-tech mb-1 text-[10px] uppercase tracking-[0.16em] text-[var(--accent-amber)]">
                    {item.tag}
                  </p>
                  <h3 className="font-display text-lg font-semibold leading-snug text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {item.desc}
                  </p>
                </div>

                <div className="mt-6 flex items-center justify-between pt-2">
                  <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--accent-champagne)] transition-transform duration-200 group-hover:translate-x-1">
                    Explore module →
                  </span>
                </div>
              </LiquidFloatCard>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};

import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { useRobotStore } from '@/store/useRobotStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useMotionLoop } from '@/hooks/useMotionLoop';
import { disconnectEsp32Socket, triggerEmergencyStop } from '@/hooks/useESP32Socket';
import { fetchTeamSession, teamLogout } from '@/lib/api';
import { ParticlesField } from '@/components/effects/ParticlesField';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import { MobileBottomNav, MobileDrawer } from '@/components/layout/MobileNav';
import { ToastContainer } from '@/components/ui/ToastContainer';
import { TeamAccessModal } from '@/components/security/TeamAccessModal';

const HomePage = lazy(() => import('@/pages/HomePage').then((m) => ({ default: m.HomePage })));
const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const StudioPage = lazy(() => import('@/pages/StudioPage').then((m) => ({ default: m.StudioPage })));
const MovementPage = lazy(() =>
  import('@/pages/MovementPage').then((m) => ({ default: m.MovementPage })),
);
const ServoControlPage = lazy(() =>
  import('@/pages/ServoControlPage').then((m) => ({ default: m.ServoControlPage })),
);
const ConnectionPage = lazy(() =>
  import('@/pages/ConnectionPage').then((m) => ({ default: m.ConnectionPage })),
);
const CalibrationPage = lazy(() =>
  import('@/pages/CalibrationPage').then((m) => ({ default: m.CalibrationPage })),
);
const DiagnosticsPage = lazy(() =>
  import('@/pages/DiagnosticsPage').then((m) => ({ default: m.DiagnosticsPage })),
);
const HistoryPage = lazy(() =>
  import('@/pages/HistoryPage').then((m) => ({ default: m.HistoryPage })),
);
const ReviewsPage = lazy(() =>
  import('@/pages/ReviewsPage').then((m) => ({ default: m.ReviewsPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

const PageLoader: React.FC = () => (
  <div className="glass-panel flex h-64 items-center justify-center rounded-3xl">
    <div className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--accent-amber)] border-t-transparent" />
      <span className="font-mono-tech uppercase tracking-[0.16em]">Loading Module</span>
    </div>
  </div>
);

export const App: React.FC = () => {
  const activePage = useRobotStore((s) => s.activePage);
  const teamVerified = useRobotStore((s) => s.teamVerified);
  const unlockTeamHardware = useRobotStore((s) => s.unlockTeamHardware);
  const lockTeamHardware = useRobotStore((s) => s.lockTeamHardware);
  const setTeamModalOpen = useRobotStore((s) => s.setTeamModalOpen);
  const reducedMotion = useThemeStore((s) => s.reducedMotion);
  const hydrateDom = useThemeStore((s) => s.hydrateDom);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const lastActivityRef = useRef(Date.now());

  // Single shared 60 FPS kinematics + focus-loss safety loop
  useMotionLoop();

  useEffect(() => {
    hydrateDom();
  }, [hydrateDom]);

  // Restore verified server-side team 2FA session if tab refreshed
  useEffect(() => {
    fetchTeamSession().then((sess) => {
      if (sess) {
        unlockTeamHardware({
          member: sess.member,
          expiresAt: sess.expiresAt,
          remainingRecoveryCodes: sess.remainingRecoveryCodes,
        });
      }
    });
  }, [unlockTeamHardware]);

  // 15-minute idle auto-lock when Hardware Mode is unlocked
  useEffect(() => {
    if (!teamVerified) return;
    lastActivityRef.current = Date.now();
    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));

    const timer = window.setInterval(async () => {
      const s = useRobotStore.getState();
      const expired = s.teamSessionExpiresAt && Date.now() >= s.teamSessionExpiresAt;
      const idle = Date.now() - lastActivityRef.current > 15 * 60 * 1000;
      if (expired || idle) {
        disconnectEsp32Socket();
        await teamLogout();
        lockTeamHardware(false);
      }
    }, 15000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, markActive));
      window.clearInterval(timer);
    };
  }, [teamVerified, lockTeamHardware]);

  // Global hotkeys: Escape = E-Stop, Ctrl/Cmd + Shift + H = Stealth Team 2FA Gate
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        if (!useRobotStore.getState().teamVerified) {
          setTeamModalOpen(true);
        } else {
          useRobotStore.getState().setActivePage('connection');
        }
        return;
      }
      if (e.key === 'Escape') {
        const activeModal = document.querySelector('[role="dialog"]');
        if (!activeModal && !useRobotStore.getState().estopActive) {
          triggerEmergencyStop(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setTeamModalOpen]);

  const renderPage = () => {
    switch (activePage) {
      case 'home':
        return <HomePage />;
      case 'dashboard':
        return <DashboardPage />;
      case 'studio':
        return <StudioPage />;
      case 'movement':
        return <MovementPage />;
      case 'servos':
        return <ServoControlPage />;
      case 'connection':
        return teamVerified ? <ConnectionPage /> : <HomePage />;
      case 'calibration':
        return <CalibrationPage />;
      case 'diagnostics':
        return <DiagnosticsPage />;
      case 'history':
        return <HistoryPage />;
      case 'reviews':
        return <ReviewsPage />;
      case 'settings':
        return <SettingsPage />;
    }
  };

  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>
      <div className="app-backdrop relative min-h-screen w-full text-[var(--text-primary)]">
        {/* Subtle technical grid & GPU-friendly particles */}
        <div aria-hidden="true" className="tech-grid-overlay pointer-events-none fixed inset-0 z-0 opacity-60" />
        <ParticlesField />

        {/* Layout container */}
        <div className="relative z-10 mx-auto flex min-h-screen max-w-[1680px] gap-4 p-3 sm:p-4">
          {/* Desktop persistent glass sidebar */}
          <div className="hidden lg:block lg:sticky lg:top-4 lg:h-[calc(100vh-2rem)]">
            <Sidebar />
          </div>

          {/* Mobile slide-in navigation */}
          <MobileDrawer open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />

          {/* Main Workspace */}
          <div className="flex min-w-0 flex-1 flex-col gap-4 pb-24 lg:pb-6">
            <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />

            <main className="flex-1">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activePage}
                  initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                >
                  <Suspense fallback={<PageLoader />}>{renderPage()}</Suspense>
                </motion.div>
              </AnimatePresence>
            </main>
          </div>
        </div>

        <MobileBottomNav />
        <TeamAccessModal />
        <ToastContainer />
      </div>
    </MotionConfig>
  );
};

export default App;

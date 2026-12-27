import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Box, Compass, Home, LayoutDashboard, SlidersHorizontal, X } from 'lucide-react';
import type { PageId } from '@/types/robot';
import { useRobotStore } from '@/store/useRobotStore';
import { Sidebar } from './Sidebar';
import { cn } from '@/lib/utils';

const QUICK_TABS: Array<{ id: PageId; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'dashboard', label: 'Dash', icon: LayoutDashboard },
  { id: 'studio', label: '3D', icon: Box },
  { id: 'movement', label: 'Move', icon: Compass },
  { id: 'servos', label: 'Servos', icon: SlidersHorizontal },
];

export const MobileBottomNav: React.FC = () => {
  const activePage = useRobotStore((s) => s.activePage);
  const setActivePage = useRobotStore((s) => s.setActivePage);

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="glass-panel-strong fixed inset-x-3 bottom-3 z-40 flex items-center justify-around rounded-2xl px-2 py-1.5 lg:hidden"
    >
      {QUICK_TABS.map((tab) => {
        const Icon = tab.icon;
        const active = activePage === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActivePage(tab.id)}
            className={cn(
              'flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[10px] font-medium transition cursor-pointer',
              active ? 'text-[var(--accent-amber)] bg-[var(--accent-amber-soft)]' : 'text-[var(--text-muted)]',
            )}
          >
            <Icon className="h-4 w-4" />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
};

export const MobileDrawer: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => (
  <AnimatePresence>
    {open && (
      <div className="fixed inset-0 z-50 lg:hidden">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        />
        <motion.div
          initial={{ x: -290 }}
          animate={{ x: 0 }}
          exit={{ x: -290 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-10 h-full w-72 p-3"
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="glass-subtle absolute top-6 right-6 z-20 rounded-lg p-1.5 text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
          <Sidebar onNavigate={onClose} />
        </motion.div>
      </div>
    )}
  </AnimatePresence>
);

import React from 'react';

/**
 * Custom KINETIC-8 logo mark inspired directly by the uploaded `dog main body*` CAD side silhouette:
 * rounded snout, cream shoulder & hip drums, central dark bay, elbow-back thighs, and vertical shins.
 */
export const QuadrupedMarkIcon: React.FC<{ className?: string }> = ({ className = 'h-6 w-6' }) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    {/* Torso core */}
    <rect x="11" y="13" width="16" height="7" rx="2.5" stroke="currentColor" strokeWidth="1.9" />
    {/* Head / snout */}
    <path
      d="M27 14.5h4.2c2.1 0 3.8 1.2 4.3 3l.4 1.6a1.5 1.5 0 0 1-1.5 1.9H27"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Front circular hip drum */}
    <circle cx="25.5" cy="17.5" r="3.4" fill="var(--accent-amber)" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.8" />
    {/* Rear circular hip drum */}
    <circle cx="12.5" cy="17.5" r="3.4" fill="var(--accent-amber)" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.8" />
    {/* Elbow-back upper legs + vertical lower legs + puck feet */}
    <path
      d="M25.5 20.9 22 25.5 24 32.5M12.5 20.9 9 25.5 11 32.5"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="24" cy="33.5" r="2" fill="currentColor" />
    <circle cx="11" cy="33.5" r="2" fill="currentColor" />
    {/* Subtle snout lens */}
    <circle cx="35.3" cy="18.2" r="1.2" fill="var(--accent-amber)" />
  </svg>
);

export const ServoJointIcon: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="8" cy="8" r="4.5" stroke="currentColor" strokeWidth="1.75" />
    <circle cx="8" cy="8" r="1.6" fill="currentColor" />
    <path d="M11.2 11.2 17 17" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    <circle cx="18.2" cy="18.2" r="2.8" stroke="currentColor" strokeWidth="1.75" />
  </svg>
);

export const EstopOctagonIcon: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <polygon
      points="7.8,2.5 16.2,2.5 21.5,7.8 21.5,16.2 16.2,21.5 7.8,21.5 2.5,16.2 2.5,7.8"
      stroke="currentColor"
      strokeWidth="1.9"
      fill="currentColor"
      fillOpacity="0.16"
    />
    <rect x="8.5" y="8.5" width="7" height="7" rx="1.2" fill="currentColor" />
  </svg>
);

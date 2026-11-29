import React from 'react';

interface ArtProps {
  className?: string;
}

/**
 * Subtle interwoven loom threads representing Bunon's supply chain coordination.
 */
export const WovenThreadArt: React.FC<ArtProps> = ({ className = 'w-28 h-28' }) => (
  <svg
    viewBox="0 0 160 160"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M18 46C48 46 56 114 86 114C116 114 122 46 146 46"
      stroke="#F5EFE4"
      strokeOpacity="0.32"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
    <path
      d="M18 80C48 80 62 32 92 32C122 32 126 126 146 126"
      stroke="#B76E50"
      strokeOpacity="0.7"
      strokeWidth="3"
      strokeLinecap="round"
    />
    <path
      d="M18 114C48 114 58 68 88 68C118 68 124 94 146 94"
      stroke="#F5EFE4"
      strokeOpacity="0.2"
      strokeWidth="1.75"
      strokeDasharray="4 5"
      strokeLinecap="round"
    />
    <circle cx="52" cy="64" r="4" fill="#F5EFE4" fillOpacity="0.65" />
    <circle cx="92" cy="32" r="4.5" fill="#B76E50" />
    <circle cx="88" cy="114" r="4" fill="#F5EFE4" fillOpacity="0.5" />
    <circle cx="122" cy="80" r="3.5" fill="#F5EFE4" fillOpacity="0.8" />
  </svg>
);

/**
 * Abstract geometric vector emblem representing Exporters (ledger & global dispatch weave).
 */
export const ExporterWeaveArt: React.FC<ArtProps> = ({ className = 'w-12 h-12' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect
      x="6"
      y="6"
      width="52"
      height="52"
      rx="14"
      fill="#3F4D32"
      stroke="#6D805B"
      strokeWidth="1.25"
    />
    <path
      d="M18 38L28 28L35 35L46 22"
      stroke="#F5EFE4"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M38 22H46V30"
      stroke="#B76E50"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M18 44H46"
      stroke="#F5EFE4"
      strokeOpacity="0.35"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <circle cx="28" cy="28" r="2.75" fill="#B76E50" />
  </svg>
);

/**
 * Abstract geometric vector emblem representing Subcontracting Factory Owners & Floor Lines.
 */
export const FactoryLoomArt: React.FC<ArtProps> = ({ className = 'w-12 h-12' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect
      x="6"
      y="6"
      width="52"
      height="52"
      rx="14"
      fill="#3F4D32"
      stroke="#6D805B"
      strokeWidth="1.25"
    />
    <path
      d="M17 43V27L27 21V29L37 21V29L47 23V43H17Z"
      stroke="#F5EFE4"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path
      d="M23 36H29M35 36H41"
      stroke="#B76E50"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
    <path
      d="M14 43H50"
      stroke="#F5EFE4"
      strokeOpacity="0.35"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Abstract two-sided trust knot representing balanced Exporter <-> Factory verification.
 */
export const TwoSidedTrustArt: React.FC<ArtProps> = ({ className = 'w-14 h-14' }) => (
  <svg
    viewBox="0 0 72 72"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect
      x="14"
      y="20"
      width="26"
      height="26"
      rx="7"
      stroke="#F5EFE4"
      strokeWidth="2.2"
      strokeOpacity="0.85"
    />
    <rect
      x="32"
      y="26"
      width="26"
      height="26"
      rx="7"
      stroke="#B76E50"
      strokeWidth="2.5"
    />
    <circle cx="36" cy="36" r="4" fill="#F5EFE4" />
    <path
      d="M20 14H52M20 58H52"
      stroke="#F5EFE4"
      strokeOpacity="0.25"
      strokeWidth="1.5"
      strokeDasharray="3 4"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Subtle geometric textile weave pattern for section header accents.
 */
export const TextileDataWave: React.FC<ArtProps> = ({ className = 'w-full h-10' }) => (
  <svg
    viewBox="0 0 420 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <path
      d="M0 24C45 8 88 36 140 20C192 4 238 34 290 18C342 2 380 28 420 14"
      stroke="#F5EFE4"
      strokeOpacity="0.22"
      strokeWidth="1.5"
    />
    <path
      d="M0 30C55 16 105 4 162 24C219 44 275 8 332 24C372 34 398 20 420 26"
      stroke="#B76E50"
      strokeOpacity="0.55"
      strokeWidth="1.8"
    />
  </svg>
);

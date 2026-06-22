import React from 'react'

const base = {
  width: 21,
  height: 21,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const
}

export const IconHome = (): React.JSX.Element => (
  <svg {...base}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
  </svg>
)

export const IconTimeline = (): React.JSX.Element => (
  <svg {...base}>
    <line x1="3" y1="12" x2="21" y2="12" />
    <circle cx="7" cy="12" r="2.2" fill="currentColor" stroke="none" />
    <circle cx="14" cy="12" r="2.2" />
    <line x1="7" y1="9.8" x2="7" y2="6" />
    <line x1="14" y1="14.2" x2="14" y2="18" />
  </svg>
)

export const IconList = (): React.JSX.Element => (
  <svg {...base}>
    <path d="M4 6.5l1.5 1.5L8.5 5" />
    <line x1="12" y1="6.5" x2="20" y2="6.5" />
    <path d="M4 13l1.5 1.5L8.5 11.5" />
    <line x1="12" y1="13" x2="20" y2="13" />
    <circle cx="5.7" cy="19" r="0.4" fill="currentColor" />
    <line x1="12" y1="19.5" x2="20" y2="19.5" />
  </svg>
)

export const IconMail = (): React.JSX.Element => (
  <svg {...base}>
    <rect x="3" y="5.5" width="18" height="13" rx="3" />
    <path d="M3.5 7.5L12 13l8.5-5.5" />
  </svg>
)

export const IconMic = (): React.JSX.Element => (
  <svg {...base}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
    <line x1="12" y1="18" x2="12" y2="21" />
  </svg>
)

export const IconGear = (): React.JSX.Element => (
  <svg {...base}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2L5.5 5.5" />
  </svg>
)

export const IconSearch = (): React.JSX.Element => (
  <svg {...base}>
    <circle cx="11" cy="11" r="6.5" />
    <line x1="15.8" y1="15.8" x2="20.5" y2="20.5" />
  </svg>
)

export const IconNote = (): React.JSX.Element => (
  <svg {...base}>
    <path d="M6 3.5h9l3 3V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 20V5a1.5 1.5 0 0 1 1-1.5z" />
    <path d="M15 3.5V7h3" />
    <line x1="8" y1="11" x2="16" y2="11" />
    <line x1="8" y1="15" x2="14" y2="15" />
  </svg>
)

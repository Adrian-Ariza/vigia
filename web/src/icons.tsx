import type { EventLabel } from './api'
import { EVENT_ICON_FILLED as FILLED, EVENT_ICON_PATHS as PATHS } from './eventIconPaths'

export function EventIcon({ label, size = 22 }: { label: EventLabel; size?: number }) {
  return (
    <svg
      className={`event-icon icon-${label}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={FILLED[label] ? 'currentColor' : 'none'}
      stroke={FILLED[label] ? 'none' : 'currentColor'}
      strokeWidth={2}
      strokeLinecap="round"
    >
      <path d={PATHS[label]} fillRule="evenodd" />
    </svg>
  )
}

export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <path d="M2 34 L15 12 L22 23 L26 17 L38 34 Z" fill="#2E9E44" />
      <path d="M15 12 L19 18.5 L15 17 L11.5 18.5 Z" fill="#FBFAF6" />
      <circle cx="30" cy="9" r="6" fill="#B3361F" />
      <rect x="29" y="5.5" width="2" height="4.5" rx="1" fill="#FBFAF6" />
      <circle cx="30" cy="12" r="1.1" fill="#FBFAF6" />
    </svg>
  )
}

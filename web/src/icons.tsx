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

const UI_ICON_PATHS = {
  home: 'M3 11 L12 4 L21 11 M5 10 V20 H10 V14 H14 V20 H19 V10',
  map: 'M3 6 L9 4 L15 6 L21 4 V18 L15 20 L9 18 L3 20 Z M9 4 V18 M15 6 V20',
  send: 'M21 3 L3 10.5 L10 13.5 L13 21 Z M10 13.5 L21 3',
  bell: 'M6 16 V11 a6 6 0 0 1 12 0 V16 L20 18 H4 Z M10 21 h4',
  pin: 'M12 21 C12 21 5 14 5 9.5 a7 7 0 0 1 14 0 C19 14 12 21 12 21 Z M12 7.5 a2 2 0 1 0 0.01 0',
  grid: 'M4 4 H10 V10 H4 Z M14 4 H20 V10 H14 Z M4 14 H10 V20 H4 Z M14 14 H20 V20 H14 Z',
  list: 'M8 6 H20 M8 12 H20 M8 18 H20 M4 6 h0.01 M4 12 h0.01 M4 18 h0.01',
  rain: 'M7 15 a4 4 0 0 1 0.5 -8 a5 5 0 0 1 9.5 1.5 a3.5 3.5 0 0 1 0 7 Z M8 18 l-1 2.5 M12 18 l-1 2.5 M16 18 l-1 2.5',
  external: 'M14 4 H20 V10 M20 4 L11 13 M18 14 V20 H4 V6 H10',
  logout: 'M15 4 H19 V20 H15 M10 8 L6 12 L10 16 M6 12 H15',
  chat: 'M4 5 H20 V16 H9 L5 20 V16 H4 Z',
  arrow: 'M5 12 H19 M13 6 L19 12 L13 18',
  shield: 'M12 3 L19 6 V11 C19 16 15.5 19.5 12 21 C8.5 19.5 5 16 5 11 V6 Z M9 12 L11 14 L15 10',
  alert: 'M12 4 L21 19 H3 Z M12 10 V14 M12 16.5 h0.01',
  note: 'M5 4 H15 L19 8 V20 H5 Z M15 4 V8 H19 M8 12 H16 M8 16 H13',
} as const

export type UiIconName = keyof typeof UI_ICON_PATHS

export function UiIcon({ name, size = 20 }: { name: UiIconName; size?: number }) {
  return (
    <svg
      className="ui-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={UI_ICON_PATHS[name]} />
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

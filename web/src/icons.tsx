import { House, Map as MapIcon, Send, Bell, MapPin, Grid2X2, List, CloudRain,
  ExternalLink, LogOut, MessageCircle, ArrowRight, ShieldCheck, TriangleAlert,
  StickyNote, Camera, Upload, Droplets, Info } from 'lucide-react'
import type { EventLabel } from './api'

/** The three supplied event illustrations share one transparent image. */
export function EventIcon({ label, size = 22 }: { label: EventLabel; size?: number }) {
  return (
    <span
      className={`event-icon icon-${label}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  )
}

const UI_ICONS = {
  home: House, map: MapIcon, send: Send, bell: Bell, pin: MapPin, grid: Grid2X2,
  list: List, rain: CloudRain, external: ExternalLink, logout: LogOut, chat: MessageCircle,
  arrow: ArrowRight, shield: ShieldCheck, alert: TriangleAlert, note: StickyNote,
  camera: Camera, upload: Upload, droplets: Droplets, info: Info,
} as const

export type UiIconName = keyof typeof UI_ICONS

export function UiIcon({ name, size = 20 }: { name: UiIconName; size?: number }) {
  const Icon = UI_ICONS[name]
  return <Icon className="ui-icon" size={size} strokeWidth={1.8} aria-hidden="true" />
}

export function BrandMark({ size = 48 }: { size?: number }) {
  return (
    <img
      className="brand-mark"
      src="/brand/geoalertabot-logo.png"
      width={size * 1.5}
      height={size}
      alt=""
      aria-hidden="true"
      decoding="async"
    />
  )
}

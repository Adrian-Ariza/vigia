import type { EventLabel } from './api'

export const EVENT_ICON_PATHS: Record<EventLabel, string> = {
  // A slope with rocks sliding down it.
  derrumbe:
    'M2 20 L10 6 L14 12 L16 10 L22 20 Z M15.5 15.5 a1.5 1.5 0 1 0 0.01 0 M19 13 a1.2 1.2 0 1 0 0.01 0 M18 9.5 a1 1 0 1 0 0.01 0',
  // Three waves.
  inundacion:
    'M2 8 q2.5 -2.5 5 0 t5 0 t5 0 t5 0 M2 13 q2.5 -2.5 5 0 t5 0 t5 0 t5 0 M2 18 q2.5 -2.5 5 0 t5 0 t5 0 t5 0',
  // A flame.
  incendio:
    'M12 2 C13 6 18 8 18 14 a6 6 0 0 1 -12 0 c0 -3 2 -5 3 -6 c0 2 1 3 2 3 c0 -3 -1 -6 -1 -9 Z',
}

export const EVENT_ICON_FILLED: Record<EventLabel, boolean> = { derrumbe: true, inundacion: false, incendio: true }

/** Inline markup for Leaflet pins, which take HTML strings. */
export function eventIconHtml(label: EventLabel): string {
  const fill = EVENT_ICON_FILLED[label] ? 'currentColor' : 'none'
  const stroke = EVENT_ICON_FILLED[label] ? 'none' : 'currentColor'
  return `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="${fill}" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round"><path d="${EVENT_ICON_PATHS[label]}" fill-rule="evenodd"/></svg>`
}

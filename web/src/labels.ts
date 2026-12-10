import type { EventLabel, Level, Report, Trust } from './api'

export const LABEL_TEXT: Record<Report['label'], string> = {
  derrumbe: 'Derrumbe',
  inundacion: 'Inundación',
  incendio: 'Incendio',
  ninguno: 'Sin evento',
}

export const EVENT_LABELS: EventLabel[] = ['derrumbe', 'inundacion', 'incendio']

export const EVENT_PLURAL: Record<EventLabel, string> = {
  derrumbe: 'Derrumbes',
  inundacion: 'Inundaciones',
  incendio: 'Incendios',
}

export const EVENT_HINT: Record<EventLabel, string> = {
  derrumbe: 'Deslizamientos, caída de rocas o tierra en vías y taludes.',
  inundacion: 'Calles anegadas, quebradas crecidas o desbordadas.',
  incendio: 'Fuego o humo en la vegetación o en construcciones.',
}

export const RESULT_TEXT: Record<Report['result'], string> = {
  confirmado: 'Confirmado',
  no_prevista: 'Alerta no prevista',
  reportado: 'Evento reportado',
  sin_evento: 'Sin evento',
  dudosa: 'Foto dudosa',
}

export const LEVEL_TEXT: Record<Level, string> = { bajo: 'Bajo', medio: 'Medio', alto: 'Alto' }

export const TRUST_TEXT: Record<Trust, string> = { confiable: 'Confiable', sospechoso: 'Sospechoso' }

export const SEVERITY_TEXT: Record<'leve' | 'grave', string> = { leve: 'baja', grave: 'alta' }

export function formatConfidence(confidence: number): string {
  return confidence >= 0.995 ? '>99 %' : `${Math.round(confidence * 100)} %`
}

export function timeAgo(iso: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000))
  if (minutes < 1) return 'hace un momento'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.round(hours / 24)
  return `hace ${days} ${days === 1 ? 'día' : 'días'}`
}

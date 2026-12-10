import type { Report } from './api'

export const LABEL_TEXT: Record<Report['label'], string> = {
  derrumbe: 'Derrumbe',
  inundacion: 'Inundación',
  incendio: 'Incendio',
  ninguno: 'Sin evento',
}

export const RESULT_TEXT: Record<Report['result'], string> = {
  confirmado: 'Confirmado',
  no_prevista: 'Alerta no prevista',
  sin_evento: 'Sin evento',
  dudosa: 'Foto dudosa',
}

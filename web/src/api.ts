import type { FeatureCollection, Polygon, MultiPolygon } from 'geojson'

export type Level = 'bajo' | 'medio' | 'alto'

export interface Factor {
  factor: string
  value?: string
  contribution: number
}

export interface CellProperties {
  cell_id: string
  barrio_id: string
  susceptibility_level: Level
  model_level: Level
  risk_level: Level
  reported_event: boolean
  raised_by_report: boolean
}

export type ReportResult = 'confirmado' | 'no_prevista' | 'sin_evento' | 'dudosa'

export interface Report {
  id: number
  created_at: string
  barrio_id: string
  barrio: string
  cell_id: string
  label: 'derrumbe' | 'inundacion' | 'incendio' | 'ninguno'
  confidence: number
  severity: 'leve' | 'grave' | null
  predicted_level: Level
  result: ReportResult
  source: string
  photo_url: string
}

export interface AppConfig {
  bot_username: string | null
  bot_url: string | null
  web_reports_enabled: boolean
  min_confidence: number
}

export interface BarrioProperties {
  barrio_id: string
  name: string
  evidence: string
  seed_source: string
  cells: number
}

export interface RiskResponse {
  today: string
  rain_source: 'open-meteo' | 'snapshot'
  rain_fetched_at: string
  extra_rain_mm: number
  month_rain_mm: number | null
  rain: Record<string, number>
  trigger: { index: number; level: Level; factors: Factor[] }
  summary: Record<string, Record<Level, number>>
  cells: FeatureCollection<Polygon, CellProperties>
}

export interface Explanation {
  cell_id: string
  barrio: string
  risk_level: Level
  model_level: Level
  reported_event: boolean
  raised_by_report: boolean
  susceptibility_level: Level
  trigger_level: Level
  slope_deg: number
  elevation_m: number
  terrain_factors: Factor[]
  rain_factors: Factor[]
  explanation: string
}

export interface Scenario {
  extraRainMm: number
  monthRainMm: number | null
}

export type Barrios = FeatureCollection<Polygon | MultiPolygon, BarrioProperties>

function scenarioParams({ extraRainMm, monthRainMm }: Scenario): string {
  const params = new URLSearchParams({ extra_rain_mm: String(extraRainMm) })
  if (monthRainMm !== null) params.set('month_rain_mm', String(monthRainMm))
  return params.toString()
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    const detail = await response.text()
    throw new Error(`Error ${response.status}: ${detail}`)
  }
  return (await response.json()) as T
}

export const fetchBarrios = (signal?: AbortSignal) => getJson<Barrios>('/api/barrios', signal)

export const fetchRisk = (scenario: Scenario, signal?: AbortSignal) =>
  getJson<RiskResponse>(`/api/risk?${scenarioParams(scenario)}`, signal)

export const fetchExplanation = (cellId: string, scenario: Scenario, signal?: AbortSignal) =>
  getJson<Explanation>(
    `/api/cells/${encodeURIComponent(cellId)}/explanation?${scenarioParams(scenario)}`,
    signal,
  )

export const fetchConfig = (signal?: AbortSignal) => getJson<AppConfig>('/api/config', signal)

export async function putScenario({ extraRainMm, monthRainMm }: Scenario): Promise<void> {
  await fetch('/api/scenario', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ extra_rain_mm: extraRainMm, month_rain_mm: monthRainMm }),
  })
}

export const fetchReports = (sinceId: number, signal?: AbortSignal) =>
  getJson<{ reports: Report[]; latest_id: number }>(`/api/reports?since_id=${sinceId}`, signal)

export async function postReport(photo: File, barrioId: string): Promise<{ message: string }> {
  const form = new FormData()
  form.set('photo', photo)
  form.set('barrio_id', barrioId)
  const response = await fetch('/api/reports', { method: 'POST', body: form })
  const body = (await response.json()) as { message?: string; detail?: string }
  if (!response.ok) throw new Error(body.detail ?? `Error ${response.status}`)
  return { message: body.message ?? '' }
}

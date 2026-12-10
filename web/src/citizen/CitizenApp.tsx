import { useEffect, useMemo, useState } from 'react'
import {
  fetchBarrios,
  fetchConfig,
  fetchExplanation,
  fetchReports,
  fetchRisk,
  fetchScenario,
  type AppConfig,
  type Barrios,
  type EventLabel,
  type Explanation,
  type Level,
  type Report,
  type RiskResponse,
  type Scenario,
} from '../api'
import { BotPoster, LevelChip, ResultChip, WebReportForm } from '../components'
import { BrandMark, EventIcon } from '../icons'
import {
  EVENT_HINT,
  EVENT_LABELS,
  EVENT_PLURAL,
  LABEL_TEXT,
  LEVEL_TEXT,
  timeAgo,
} from '../labels'
import { RiskMap, type MapLayers } from '../RiskMap'

const POLL_MS = 3000
const TOAST_MS = 7000
const REPORT_TTL_MS = 72 * 60 * 60 * 1000
const REAL_FORECAST: Scenario = { extraRainMm: 0, monthRainMm: null }

const LAYER_TEXT: Record<keyof MapLayers, string> = {
  reports: 'Reportes ciudadanos',
  cells: 'Riesgo de deslizamiento',
  barrios: 'Límites de los barrios',
}

function sameScenario(a: Scenario, b: Scenario): boolean {
  return a.extraRainMm === b.extraRainMm && a.monthRainMm === b.monthRainMm
}

function RainGauge({ level }: { level: Level }) {
  const levels: Level[] = ['bajo', 'medio', 'alto']
  const active = levels.indexOf(level)
  // Three arcs of a half circle, the active one in full colour.
  const arcs = [
    'M 10 60 A 50 50 0 0 1 35 16.7',
    'M 39 14.3 A 50 50 0 0 1 81 14.3',
    'M 85 16.7 A 50 50 0 0 1 110 60',
  ]
  return (
    <svg className="gauge" viewBox="0 0 120 66" role="img" aria-label={`Nivel ${LEVEL_TEXT[level]}`}>
      {arcs.map((d, i) => (
        <path key={d} d={d} className={`gauge-${levels[i]}${i === active ? ' active' : ''}`} />
      ))}
    </svg>
  )
}

export default function CitizenApp() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [barrios, setBarrios] = useState<Barrios | null>(null)
  const [scenario, setScenario] = useState<Scenario>(REAL_FORECAST)
  const [risk, setRisk] = useState<RiskResponse | null>(null)
  const [reports, setReports] = useState<Report[]>([])
  const [reportsVersion, setReportsVersion] = useState(0)
  const [toast, setToast] = useState<Report | null>(null)
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null)
  const [focus, setFocus] = useState<{ cellId: string; nonce: number } | null>(null)
  const [explanation, setExplanation] = useState<Explanation | null>(null)
  const [visibleEvents, setVisibleEvents] = useState<Set<EventLabel>>(new Set(EVENT_LABELS))
  const [layers, setLayers] = useState<MapLayers>({ cells: true, reports: true, barrios: true })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([fetchConfig(controller.signal), fetchBarrios(controller.signal)])
      .then(([cfg, b]) => {
        setConfig(cfg)
        setBarrios(b)
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(String(e))
      })
    return () => controller.abort()
  }, [])

  // New reliable reports and the shared rain scenario (set by the administrator).
  useEffect(() => {
    let latestId = 0
    let first = true
    let stopped = false
    async function poll() {
      try {
        const [data, shared] = await Promise.all([fetchReports(latestId), fetchScenario()])
        if (stopped) return
        setScenario((current) => (sameScenario(current, shared) ? current : shared))
        const cutoff = Date.now() - REPORT_TTL_MS
        if (data.reports.length > 0) {
          latestId = data.latest_id
          setReports((current) =>
            [...current, ...data.reports].filter((r) => new Date(r.created_at).getTime() >= cutoff),
          )
          setReportsVersion((v) => v + 1)
          if (!first) setToast(data.reports[data.reports.length - 1])
        }
      } catch {
        // the next poll retries
      } finally {
        first = false
      }
    }
    poll()
    const timer = setInterval(poll, POLL_MS)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const controller = new AbortController()
    fetchRisk(scenario, controller.signal)
      .then((data) => {
        setRisk(data)
        setError(null)
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(String(e))
      })
    return () => controller.abort()
  }, [scenario, reportsVersion])

  useEffect(() => {
    if (!selectedCellId) return
    const controller = new AbortController()
    fetchExplanation(selectedCellId, scenario, controller.signal)
      .then(setExplanation)
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(String(e))
      })
    return () => controller.abort()
  }, [selectedCellId, scenario, reportsVersion])

  const shownReports = useMemo(
    () => reports.filter((r) => r.label !== 'ninguno' && visibleEvents.has(r.label)),
    [reports, visibleEvents],
  )
  const counts = useMemo(() => {
    const result: Record<EventLabel, number> = { derrumbe: 0, inundacion: 0, incendio: 0 }
    for (const r of reports) if (r.label !== 'ninguno') result[r.label] += 1
    return result
  }, [reports])
  const recent = [...shownReports].reverse().slice(0, 6)
  const barrioNames = Object.fromEntries(
    (barrios?.features ?? []).map((f) => [f.properties.barrio_id, f.properties.name]),
  )
  const simulated = !sameScenario(scenario, REAL_FORECAST)

  function toggleEvent(label: EventLabel) {
    setVisibleEvents((current) => {
      const next = new Set(current)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }

  function showOnMap(report: Report) {
    setSelectedCellId(report.cell_id)
    setFocus({ cellId: report.cell_id, nonce: Date.now() })
    document.getElementById('mapa')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  return (
    <div className="citizen">
      <header className="topbar">
        <a className="brand" href="/">
          <BrandMark />
          <span>
            <b>Vigía</b>
            <small>Pamplona · riesgos ambientales</small>
          </span>
        </a>
        <nav aria-label="Secciones">
          <a href="#mapa">Mapa</a>
          <a href="#reportes">Reportes</a>
          <a href="#reportar" className="nav-cta">
            Reportar
          </a>
        </nav>
      </header>

      <aside className="side side-left" aria-label="Filtros del mapa">
        <section className="intro">
          <h1>Mapa de riesgos</h1>
          <p className="muted">
            Riesgo de deslizamiento por cuadras y reportes ciudadanos de las últimas 72 horas.
          </p>
        </section>

        <section className="card">
          <h2>Filtrar por evento</h2>
          <div className="event-filters">
            {EVENT_LABELS.map((label) => (
              <button
                key={label}
                type="button"
                className={`event-filter filter-${label}`}
                aria-pressed={visibleEvents.has(label)}
                onClick={() => toggleEvent(label)}
              >
                <EventIcon label={label} size={26} />
                <span>{EVENT_PLURAL[label]}</span>
                <small>{counts[label]}</small>
              </button>
            ))}
          </div>
        </section>

        <section className="card">
          <h2>Capas del mapa</h2>
          <ul className="toggles">
            {(Object.keys(LAYER_TEXT) as (keyof MapLayers)[]).map((key) => (
              <li key={key}>
                <label className="switch">
                  <span>{LAYER_TEXT[key]}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={layers[key]}
                    onChange={(e) => setLayers((l) => ({ ...l, [key]: e.target.checked }))}
                  />
                </label>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2>Leyenda</h2>
          <ul className="legend">
            <li>
              <i className="swatch swatch-alto" /> <b>Riesgo alto</b>
            </li>
            <li>
              <i className="swatch swatch-medio" /> <b>Riesgo medio</b>
            </li>
            <li>
              <i className="swatch swatch-bajo" /> <b>Riesgo bajo</b>
            </li>
            <li>
              <i className="swatch swatch-event" /> Cuadra con un derrumbe o inundación reportado
            </li>
            <li>
              <i className="swatch swatch-raised" /> Subió un nivel por un reporte a menos de 200 m
            </li>
            <li>
              <i className="swatch swatch-barrio" /> Límite aproximado del barrio
            </li>
          </ul>
          <p className="muted small">
            Los incendios aparecen como reportes, pero no cambian el riesgo de deslizamiento.
          </p>
        </section>
      </aside>

      <main className="map-wrap" id="mapa">
        <RiskMap
          barrios={barrios}
          risk={risk}
          reports={shownReports}
          selectedCellId={selectedCellId}
          onSelectCell={setSelectedCellId}
          layers={layers}
          focus={focus}
        />
        {simulated && (
          <div className="scenario-banner" role="status">
            Escenario simulado: {scenario.extraRainMm} mm extra en 3 días
            {scenario.monthRainMm !== null && ` · ${scenario.monthRainMm} mm el último mes`}
          </div>
        )}
        {config?.bot_url && <BotPoster botUrl={config.bot_url} />}
        {toast && toast.label !== 'ninguno' && (
          <div className="toast" role="status">
            <EventIcon label={toast.label} />
            <b>Nuevo reporte en {toast.barrio}:</b> {LABEL_TEXT[toast.label]}
          </div>
        )}
      </main>

      <aside className="side side-right" aria-label="Información">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        {risk && (
          <section className="card weather">
            <h2>Pamplona, Norte de Santander</h2>
            <div className="weather-row">
              <div>
                <b>{Math.round(risk.rain.rain_window_mm)} mm</b>
                <span className="muted small">lluvia en 3 días</span>
              </div>
              <div>
                <b>{Math.round(risk.rain.rain_prev_30d_mm)} mm</b>
                <span className="muted small">el último mes</span>
              </div>
            </div>
            <p className="muted small">
              {risk.rain_source === 'open-meteo' ? 'Pronóstico de Open-Meteo' : 'Datos guardados'} ·{' '}
              {risk.today}
              {simulated && ' · incluye el escenario simulado'}
            </p>
          </section>
        )}

        {risk && (
          <section className="card level">
            <h2>Nivel de lluvia (detonante)</h2>
            <div className="level-row">
              <RainGauge level={risk.trigger.level} />
              <div>
                <LevelChip level={risk.trigger.level} />
                <p className="muted small">
                  Cuánto aumenta la lluvia el riesgo de deslizamiento hoy. Por barrio:
                </p>
              </div>
            </div>
            <ul className="barrio-list">
              {Object.entries(risk.summary).map(([barrioId, c]) => (
                <li key={barrioId}>
                  <b>{barrioNames[barrioId] ?? barrioId}</b>
                  <span>
                    {c.alto} alto · {c.medio} medio · {c.bajo} bajo
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="card" id="reportes">
          <h2>Reportes recientes</h2>
          {recent.length > 0 ? (
            <ul className="report-list">
              {recent.map((r) => (
                <li key={r.id}>
                  <button type="button" className="report-item" onClick={() => showOnMap(r)}>
                    <img src={r.photo_url} alt={`Foto del reporte ${r.id} en ${r.barrio}`} />
                    <span>
                      <span className="report-title">
                        {r.label !== 'ninguno' && <EventIcon label={r.label} size={18} />}
                        <b>{LABEL_TEXT[r.label]}</b>
                      </span>
                      <span className="muted small">
                        {r.barrio} · {timeAgo(r.created_at)}
                      </span>
                      <ResultChip result={r.result} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No hay reportes confiables en las últimas 72 horas.</p>
          )}
        </section>

        <section className="card">
          <h2>¿Por qué este nivel?</h2>
          {explanation ? (
            <div className="explanation">
              <p>
                <b>{explanation.barrio}</b> <LevelChip level={explanation.risk_level} />
              </p>
              <p>{explanation.explanation}</p>
              <p className="muted small">
                Pendiente {explanation.slope_deg}° · altitud {explanation.elevation_m} m
              </p>
            </div>
          ) : (
            <p className="muted">Toca una cuadra del mapa para ver la explicación.</p>
          )}
        </section>

        <section className="card" id="reportar">
          <h2>Reportar un evento</h2>
          <ul className="event-help">
            {EVENT_LABELS.map((label) => (
              <li key={label}>
                <EventIcon label={label} />
                <span>
                  <b>{EVENT_PLURAL[label]}</b>
                  <span className="muted small">{EVENT_HINT[label]}</span>
                </span>
              </li>
            ))}
          </ul>
          {config?.bot_url && (
            <a className="button primary" href={config.bot_url} target="_blank" rel="noreferrer">
              Reportar por Telegram (@{config.bot_username})
            </a>
          )}
          {config?.web_reports_enabled && barrios && (
            <details>
              <summary>Enviar una foto desde aquí</summary>
              <WebReportForm barrios={barrios} />
            </details>
          )}
          <p className="muted small">
            Una inteligencia artificial revisa cada foto; solo los reportes confiables aparecen en el
            mapa. En una emergencia llama al 123.
          </p>
        </section>

        <footer className="muted small">
          Nivel de riesgo relativo, no un pronóstico de un evento concreto. Cuadrícula de 100 m; los
          límites de los barrios son aproximados.
        </footer>
      </aside>
    </div>
  )
}

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  fetchBarrios,
  fetchConfig,
  fetchExplanation,
  fetchReports,
  fetchRisk,
  postReport,
  putScenario,
  type AppConfig,
  type Barrios,
  type Explanation,
  type Level,
  type Report,
  type RiskResponse,
  type Scenario,
} from './api'
import { LABEL_TEXT, RESULT_TEXT } from './labels'
import { RiskMap } from './RiskMap'

const DEBOUNCE_MS = 250
const POLL_MS = 3000
const TOAST_MS = 7000
const LEVEL_TEXT: Record<Level, string> = { bajo: 'Bajo', medio: 'Medio', alto: 'Alto' }

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])
  return debounced
}

function LevelChip({ level }: { level: Level }) {
  return <span className={`chip chip-${level}`}>{LEVEL_TEXT[level]}</span>
}

function ResultChip({ result }: { result: Report['result'] }) {
  return <span className={`chip result-${result}`}>{RESULT_TEXT[result]}</span>
}

function WebReportForm({ barrios }: { barrios: Barrios }) {
  const [barrioId, setBarrioId] = useState(barrios.features[0]?.properties.barrio_id ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!file) return
    setSending(true)
    setStatus('Analizando la foto...')
    try {
      setStatus((await postReport(file, barrioId)).message)
    } catch (e: unknown) {
      setStatus(e instanceof Error ? e.message : String(e))
    } finally {
      setSending(false)
    }
  }

  return (
    <form className="report-form" onSubmit={submit}>
      <label>
        Barrio
        <select value={barrioId} onChange={(e) => setBarrioId(e.target.value)}>
          {barrios.features.map((f) => (
            <option key={f.properties.barrio_id} value={f.properties.barrio_id}>
              {f.properties.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Foto
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <button type="submit" disabled={!file || sending}>
        Enviar reporte
      </button>
      {status && <p className="muted">{status}</p>}
    </form>
  )
}

export default function App() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [barrios, setBarrios] = useState<Barrios | null>(null)
  const [risk, setRisk] = useState<RiskResponse | null>(null)
  const [reports, setReports] = useState<Report[]>([])
  const [reportsVersion, setReportsVersion] = useState(0)
  const [toast, setToast] = useState<Report | null>(null)
  const [extraRainMm, setExtraRainMm] = useState(0)
  const [useRealMonth, setUseRealMonth] = useState(true)
  const [monthRainMm, setMonthRainMm] = useState(150)
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null)
  const [explanation, setExplanation] = useState<Explanation | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Memoised so the object only changes when a slider does; a new object on every render
  // would re-trigger the debounce and refetch the risk in a loop.
  const scenarioInput = useMemo<Scenario>(
    () => ({ extraRainMm, monthRainMm: useRealMonth ? null : monthRainMm }),
    [extraRainMm, useRealMonth, monthRainMm],
  )
  const scenario = useDebounced(scenarioInput, DEBOUNCE_MS)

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

  // The bot compares new reports with the scenario on screen, so the server keeps a copy.
  useEffect(() => {
    putScenario(scenario).catch(() => undefined)
  }, [scenario])

  useEffect(() => {
    let latestId = 0
    let first = true
    let stopped = false
    async function poll() {
      try {
        const data = await fetchReports(latestId)
        if (stopped || data.reports.length === 0) return
        latestId = data.latest_id
        setReports((current) => [...current, ...data.reports])
        setReportsVersion((v) => v + 1)
        if (!first) setToast(data.reports[data.reports.length - 1])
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

  const barrioNames = Object.fromEntries(
    (barrios?.features ?? []).map((f) => [f.properties.barrio_id, f.properties.name]),
  )
  const realMonth = risk && useRealMonth ? risk.rain.rain_prev_30d_mm : null
  const recent = [...reports].reverse().slice(0, 5)

  return (
    <div className="layout">
      <div className="map-wrap">
        <RiskMap
          barrios={barrios}
          risk={risk}
          reports={reports}
          selectedCellId={selectedCellId}
          onSelectCell={setSelectedCellId}
        />
        {config?.bot_url && (
          <aside className="bot-card" aria-label="Reportar con Telegram">
            <img className="bot-logo" src="/geoalertabot.png" alt="Logo de GeoAlertaBot" />
            <img
              className="bot-qr"
              src="/api/bot-qr.svg"
              alt={`Código QR para abrir @${config.bot_username} en Telegram`}
            />
            <p>
              <b>¿Ves un derrumbe o una inundación?</b>
              <br />
              Escanea y repórtalo en{' '}
              <a href={config.bot_url} target="_blank" rel="noreferrer">
                @{config.bot_username}
              </a>
            </p>
          </aside>
        )}
        {toast && (
          <div className="toast" role="status">
            <b>Nuevo reporte en {toast.barrio}:</b> {LABEL_TEXT[toast.label]}{' '}
            <ResultChip result={toast.result} />
          </div>
        )}
      </div>
      <aside className="panel">
        <header>
          <p className="eyebrow">Vigía · Pamplona</p>
          <h1>Riesgo de deslizamiento por cuadras</h1>
          {risk && (
            <p className="muted">
              Lluvia {risk.rain_source === 'open-meteo' ? 'de Open-Meteo' : 'guardada (sin conexión)'}{' '}
              · {risk.today}
            </p>
          )}
        </header>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <section>
          <h2>Simulador de lluvia</h2>
          <label className="slider">
            <span>
              Lluvia extra en los próximos 3 días: <b>{extraRainMm} mm</b>
            </span>
            <input
              type="range"
              min={0}
              max={300}
              step={10}
              value={extraRainMm}
              onChange={(e) => setExtraRainMm(Number(e.target.value))}
            />
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={useRealMonth}
              onChange={(e) => setUseRealMonth(e.target.checked)}
            />
            Usar la lluvia real del último mes
            {realMonth !== null && <b> ({Math.round(realMonth)} mm)</b>}
          </label>
          {!useRealMonth && (
            <label className="slider">
              <span>
                Lluvia del último mes (suelo húmedo): <b>{monthRainMm} mm</b>
              </span>
              <input
                type="range"
                min={0}
                max={500}
                step={10}
                value={monthRainMm}
                onChange={(e) => setMonthRainMm(Number(e.target.value))}
              />
            </label>
          )}
          {(extraRainMm > 0 || !useRealMonth) && (
            <button
              type="button"
              onClick={() => {
                setExtraRainMm(0)
                setUseRealMonth(true)
              }}
            >
              Volver al pronóstico real
            </button>
          )}
        </section>

        {risk && (
          <section>
            <h2>
              Lluvia en 3 días: {Math.round(risk.rain.rain_window_mm)} mm{' '}
              <LevelChip level={risk.trigger.level} />
            </h2>
            <ul className="barrio-list">
              {Object.entries(risk.summary).map(([barrioId, counts]) => (
                <li key={barrioId}>
                  <b>{barrioNames[barrioId] ?? barrioId}</b>
                  <span>
                    {counts.alto} alto · {counts.medio} medio · {counts.bajo} bajo
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2>¿Por qué?</h2>
          {explanation ? (
            <div className="explanation">
              <p>
                <b>{explanation.barrio}</b> <LevelChip level={explanation.risk_level} />
              </p>
              <p>{explanation.explanation}</p>
              <p className="muted">
                Pendiente {explanation.slope_deg}° · altitud {explanation.elevation_m} m
              </p>
            </div>
          ) : (
            <p className="muted">Haz clic en una cuadra del mapa para ver su explicación.</p>
          )}
        </section>

        <section>
          <h2>Reportes ciudadanos</h2>
          {config?.bot_url && (
            <p className="muted">
              Los reportes llegan por Telegram a{' '}
              <a href={config.bot_url} target="_blank" rel="noreferrer">
                @{config.bot_username}
              </a>
              .
            </p>
          )}
          {recent.length > 0 ? (
            <ul className="report-list">
              {recent.map((r) => (
                <li key={r.id}>
                  <img src={r.photo_url} alt={`Foto del reporte ${r.id}`} />
                  <div>
                    <b>{LABEL_TEXT[r.label]}</b> · {r.barrio}
                    <br />
                    <ResultChip result={r.result} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Aún no hay reportes en las últimas 72 horas.</p>
          )}
          {config?.web_reports_enabled && barrios && (
            <details>
              <summary>Enviar un reporte desde aquí</summary>
              <WebReportForm barrios={barrios} />
            </details>
          )}
        </section>

        <footer className="muted">
          Nivel de riesgo relativo, no un pronóstico de un evento concreto. Cuadrícula de 100 m;
          los límites de los barrios son aproximados. Un reporte con evento marca su cuadra y sube un
          nivel las cuadras a menos de 200 m durante 72 horas.
        </footer>
      </aside>
    </div>
  )
}

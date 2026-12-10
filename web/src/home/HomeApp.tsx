import { useEffect, useMemo, useState } from 'react'
import {
  fetchBarrios,
  fetchConfig,
  fetchReports,
  fetchRisk,
  fetchScenario,
  type AppConfig,
  type Barrios,
  type EventLabel,
  type Level,
  type Report,
  type RiskResponse,
  type Scenario,
} from '../api'
import { LevelChip, RainGauge, ResultChip, SiteHeader, WebReportForm } from '../components'
import { EventIcon, UiIcon } from '../icons'
import { EVENT_HINT, EVENT_LABELS, EVENT_PLURAL, LABEL_TEXT, LEVEL_TEXT, timeAgo } from '../labels'
import { RiskMap } from '../RiskMap'

const POLL_MS = 10000
const RECENT_ALERTS = 5
const LEVELS: Level[] = ['alto', 'medio', 'bajo']

const TRIGGER_TEXT: Record<Level, string> = {
  bajo: 'La lluvia prevista casi no aumenta el riesgo de deslizamiento.',
  medio: 'La lluvia prevista aumenta el riesgo en las laderas susceptibles.',
  alto: 'La lluvia prevista aumenta mucho el riesgo: evita taludes y quebradas.',
}

function noop() {}

function joinNames(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : names.join('')
}

/** Public data shared by the sections of the home page, refreshed every few seconds. */
function usePublicData() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [barrios, setBarrios] = useState<Barrios | null>(null)
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [risk, setRisk] = useState<RiskResponse | null>(null)
  const [reports, setReports] = useState<Report[]>([])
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

  useEffect(() => {
    let stopped = false
    async function poll() {
      try {
        const [list, shared] = await Promise.all([fetchReports(0), fetchScenario()])
        if (stopped) return
        setReports(list.reports)
        setScenario((current) =>
          current?.extraRainMm === shared.extraRainMm && current.monthRainMm === shared.monthRainMm
            ? current
            : shared,
        )
      } catch {
        // the next poll retries
      }
    }
    poll()
    const timer = setInterval(poll, POLL_MS)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [])

  const reportCount = reports.length
  useEffect(() => {
    if (!scenario) return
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
  }, [scenario, reportCount])

  return { config, barrios, scenario, risk, reports, error }
}

function Hero({
  config,
  risk,
  reportCount,
  barrioNames,
}: {
  config: AppConfig | null
  risk: RiskResponse | null
  reportCount: number
  barrioNames: string[]
}) {
  const reportHref = config?.bot_url ?? '#reportar'
  return (
    <section className="hero" aria-labelledby="hero-title">
      <svg className="hero-art" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <path d="M0 260 L170 130 L300 220 L460 90 L620 210 L760 120 L930 230 L1080 140 L1200 210 V400 H0 Z" />
        <path d="M0 320 L140 230 L280 300 L430 200 L590 290 L740 220 L900 300 L1050 230 L1200 290 V400 H0 Z" />
        <path d="M0 370 L200 320 L380 360 L560 310 L760 360 L960 320 L1200 360 V400 H0 Z" />
      </svg>
      <div className="hero-text">
        <span className="place-chip">
          <UiIcon name="pin" size={16} />
          Pamplona, Norte de Santander
        </span>
        <h1 id="hero-title">Reporta y consulta riesgos ambientales</h1>
        <p className="hero-events">Derrumbes · Inundaciones · Incendios</p>
        <p className="hero-lead">
          Envía una foto de lo que está pasando. Una inteligencia artificial la revisa y el mapa de
          riesgo de {barrioNames.length > 0 ? joinNames(barrioNames) : 'los barrios de ladera'} se
          actualiza en segundos.
        </p>
        <div className="hero-actions">
          <a
            className="button primary"
            href={reportHref}
            {...(config?.bot_url ? { target: '_blank', rel: 'noreferrer' } : {})}
          >
            <UiIcon name="send" size={18} />
            Reportar ahora
          </a>
          <a className="button ghost" href="/mapa/">
            <UiIcon name="map" size={18} />
            Ver mapa
          </a>
        </div>
      </div>
      <aside className="hero-status card" aria-label="Situación actual">
        <h2>Situación ahora</h2>
        {risk ? (
          <>
            <div className="status-level">
              <RainGauge level={risk.trigger.level} />
              <div>
                <span className="muted small">Lluvia como detonante</span>
                <LevelChip level={risk.trigger.level} />
              </div>
            </div>
            <dl className="status-facts">
              <div>
                <dt>Lluvia en 3 días</dt>
                <dd>{Math.round(risk.rain.rain_window_mm)} mm</dd>
              </div>
              <div>
                <dt>Reportes en 72 h</dt>
                <dd>{reportCount}</dd>
              </div>
            </dl>
          </>
        ) : (
          <p className="muted">Cargando el pronóstico...</p>
        )}
      </aside>
    </section>
  )
}

function EventCards({ counts }: { counts: Record<EventLabel, number> }) {
  return (
    <section className="event-cards" aria-label="Tipos de evento">
      {EVENT_LABELS.map((label) => (
        <a key={label} className={`card event-card event-card-${label}`} href={`/mapa/?evento=${label}`}>
          <span className="event-card-icon">
            <EventIcon label={label} size={30} />
          </span>
          <span className="event-card-body">
            <b>{EVENT_PLURAL[label]}</b>
            <span className="muted small">{EVENT_HINT[label]}</span>
            <span className="event-card-count">
              {counts[label] === 1 ? '1 reporte' : `${counts[label]} reportes`} en 72 h
              <UiIcon name="arrow" size={16} />
            </span>
          </span>
        </a>
      ))}
    </section>
  )
}

function RecentAlerts({ reports }: { reports: Report[] }) {
  const recent = [...reports]
    .filter((r) => r.label !== 'ninguno')
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, RECENT_ALERTS)
  return (
    <article className="card alerts" id="alertas" aria-labelledby="alerts-title">
      <header className="card-head">
        <h2 id="alerts-title">
          <UiIcon name="bell" size={18} />
          Alertas recientes
        </h2>
        <a href="/mapa/#reportes" className="see-all">
          Ver todas
        </a>
      </header>
      {recent.length > 0 ? (
        <ul className="alert-list">
          {recent.map((r) => (
            <li key={r.id}>
              <a href="/mapa/#reportes" className="alert-item">
                {r.label !== 'ninguno' && (
                  <span className={`alert-icon alert-icon-${r.label}`}>
                    <EventIcon label={r.label} size={20} />
                  </span>
                )}
                <span className="alert-text">
                  <b>{LABEL_TEXT[r.label]}</b>
                  <span className="muted small">
                    {r.barrio} · {timeAgo(r.created_at)}
                  </span>
                </span>
                <ResultChip result={r.result} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No hay reportes confiables en las últimas 72 horas.</p>
      )}
    </article>
  )
}

function InfoCards({
  config,
  risk,
  barrioNames,
}: {
  config: AppConfig | null
  risk: RiskResponse | null
  barrioNames: Record<string, string>
}) {
  const simulated = risk !== null && (risk.extra_rain_mm > 0 || risk.month_rain_mm !== null)
  return (
    <section className="info-cards" aria-label="Información">
      <article className="card info-card">
        <span className="info-icon">
          <UiIcon name="chat" />
        </span>
        <h2>Chat con GeoAlertaBot</h2>
        <p className="muted small">
          Envía la foto y el barrio desde Telegram; el bot te responde con el resultado.
        </p>
        {config?.bot_url ? (
          <a className="text-link" href={config.bot_url} target="_blank" rel="noreferrer">
            Abrir @{config.bot_username}
            <UiIcon name="arrow" size={16} />
          </a>
        ) : (
          <a className="text-link" href="#reportar">
            Reportar desde la web
            <UiIcon name="arrow" size={16} />
          </a>
        )}
      </article>

      <article className="card info-card">
        <span className="info-icon">
          <UiIcon name="grid" />
        </span>
        <h2>Situación por barrio</h2>
        {risk ? (
          <ul className="barrio-levels">
            {Object.entries(risk.summary).map(([barrioId, counts]) => (
              <li key={barrioId}>
                <span>{barrioNames[barrioId] ?? barrioId}</span>
                <span className="level-dots">
                  {LEVELS.map((level) => (
                    <span key={level} className={`dot dot-${level}`} title={`Riesgo ${LEVEL_TEXT[level]}`}>
                      {counts[level]}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Cargando...</p>
        )}
        <p className="muted small">Cuadras de 100 m en riesgo alto, medio y bajo.</p>
      </article>

      <article className="card info-card">
        <span className="info-icon">
          <UiIcon name="rain" />
        </span>
        <h2>Lluvia y pronóstico</h2>
        {risk ? (
          <>
            <div className="rain-figures">
              <div>
                <b>{Math.round(risk.rain.rain_window_mm)} mm</b>
                <span className="muted small">próximos 3 días</span>
              </div>
              <div>
                <b>{Math.round(risk.rain.rain_prev_30d_mm)} mm</b>
                <span className="muted small">último mes</span>
              </div>
            </div>
            <p className="muted small">
              {TRIGGER_TEXT[risk.trigger.level]}{' '}
              {risk.rain_source === 'open-meteo' ? 'Pronóstico de Open-Meteo' : 'Último pronóstico guardado'}
              {simulated && ' · escenario simulado'}.
            </p>
          </>
        ) : (
          <p className="muted small">Cargando el pronóstico...</p>
        )}
      </article>
    </section>
  )
}

function ReportSection({ config, barrios }: { config: AppConfig | null; barrios: Barrios | null }) {
  return (
    <section className="card report-section" id="reportar" aria-labelledby="report-title">
      <div className="report-steps">
        <h2 id="report-title">Reportar un evento</h2>
        <ol className="steps">
          <li>
            <b>Toma una foto</b>
            <span className="muted small">Del derrumbe, la inundación o el incendio, sin ponerte en riesgo.</span>
          </li>
          <li>
            <b>Indica el barrio</b>
            <span className="muted small">Elige el barrio o comparte tu ubicación desde Telegram.</span>
          </li>
          <li>
            <b>La IA revisa la foto</b>
            <span className="muted small">
              Si es confiable aparece en el mapa; un derrumbe o una inundación sube el riesgo de las
              cuadras cercanas durante 72 horas.
            </span>
          </li>
        </ol>
        <div className="row">
          {config?.bot_url && (
            <a className="button primary" href={config.bot_url} target="_blank" rel="noreferrer">
              <UiIcon name="send" size={18} />
              Reportar por Telegram
            </a>
          )}
        </div>
        {config?.web_reports_enabled && barrios && (
          <details className="web-report">
            <summary>Enviar una foto desde aquí</summary>
            <WebReportForm barrios={barrios} />
          </details>
        )}
        <p className="emergency">
          <UiIcon name="alert" size={18} />
          <span>
            En una emergencia llama al <b>123</b>.
          </span>
        </p>
      </div>
      {config?.bot_url && (
        <a className="report-poster" href={config.bot_url} target="_blank" rel="noreferrer">
          <img
            src="/geoalertabot-poster.webp"
            alt="Escanéame para usar GeoAlertaBot: reporta derrumbes, inundaciones e incendios en Telegram"
          />
        </a>
      )}
    </section>
  )
}

export default function HomeApp() {
  const { config, barrios, risk, reports, error } = usePublicData()

  const counts = useMemo(() => {
    const result: Record<EventLabel, number> = { derrumbe: 0, inundacion: 0, incendio: 0 }
    for (const r of reports) if (r.label !== 'ninguno') result[r.label] += 1
    return result
  }, [reports])
  const barrioNames = useMemo(
    () =>
      Object.fromEntries((barrios?.features ?? []).map((f) => [f.properties.barrio_id, f.properties.name])),
    [barrios],
  )
  const eventReports = useMemo(() => reports.filter((r) => r.label !== 'ninguno'), [reports])

  return (
    <div className="home">
      <SiteHeader current="inicio" />
      <main className="home-main">
        <Hero
          config={config}
          risk={risk}
          reportCount={eventReports.length}
          barrioNames={Object.values(barrioNames)}
        />

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <EventCards counts={counts} />

        <div className="home-grid">
          <article className="card home-map" aria-labelledby="map-title">
            <header className="card-head">
              <h2 id="map-title">
                <span className="live-dot" aria-hidden="true" />
                Mapa de riesgos en tiempo real
              </h2>
              {risk && <LevelChip level={risk.trigger.level} />}
            </header>
            <div className="home-map-frame">
              <RiskMap
                barrios={barrios}
                risk={risk}
                reports={eventReports}
                selectedCellId={null}
                onSelectCell={noop}
              />
              <a className="button map-open" href="/mapa/">
                Abrir mapa completo
                <UiIcon name="arrow" size={16} />
              </a>
            </div>
          </article>
          <RecentAlerts reports={reports} />
        </div>

        <InfoCards config={config} risk={risk} barrioNames={barrioNames} />

        <ReportSection config={config} barrios={barrios} />
      </main>
      <footer className="home-footer muted small">
        Nivel de riesgo relativo, no un pronóstico de un evento concreto. Cuadrícula de 100 m; los
        límites de los barrios son aproximados. Datos: Open-Meteo, Servicio Geológico Colombiano,
        DesInventar y OpenStreetMap.
      </footer>
    </div>
  )
}

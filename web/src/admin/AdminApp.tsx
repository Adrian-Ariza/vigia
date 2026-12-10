import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AdminAccessError,
  checkAdminSession,
  deleteAdminReport,
  fetchAdminPhoto,
  fetchAdminReports,
  fetchBarrios,
  fetchRisk,
  fetchScenario,
  MAX_NOTE_LENGTH,
  putAdminNote,
  putAdminScenario,
  type AdminReport,
  type AdminReportList,
  type Barrios,
  type Level,
  type RiskResponse,
  type Scenario,
  type Trust,
} from '../api'
import { LevelChip, RainGauge, ResultChip } from '../components'
import { BrandMark, EventIcon, UiIcon, type UiIconName } from '../icons'
import { ThemeToggle } from '../ThemeToggle'
import { formatConfidence, LABEL_TEXT, SEVERITY_TEXT, timeAgo, TRUST_TEXT } from '../labels'
import { RiskMap } from '../RiskMap'
import { DonutChart, TrendChart, type Segment, type TrendPoint } from './charts'

const TOKEN_KEY = 'vigia-admin-token'
const REFRESH_MS = 10000

type Filter = 'todos' | Trust

function noop() {}

const FILTER_TEXT: Record<Filter, string> = {
  todos: 'Todos',
  sospechoso: 'Sospechosos',
  confiable: 'Confiables',
}

function readToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function storeToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // private mode: the token lives only in memory
  }
}

/** Report photos need the admin token, so they are fetched and shown as object URLs. */
function useAdminPhoto(token: string, url: string | null): string | null {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!url) return
    let objectUrl: string | null = null
    let cancelled = false
    fetchAdminPhoto(token, url)
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setSrc(objectUrl)
      })
      .catch(() => setSrc(null))
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setSrc(null)
    }
  }, [token, url])
  return src
}

function AdminPhoto({ token, report, className }: { token: string; report: AdminReport; className: string }) {
  const src = useAdminPhoto(token, report.photo_url)
  return src ? (
    <img className={className} src={src} alt={`Foto del reporte ${report.id}`} />
  ) : (
    <span className={`${className} photo-placeholder`} aria-hidden="true" />
  )
}

function Login({ onSignedIn }: { onSignedIn: (token: string) => void }) {
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setChecking(true)
    setError(null)
    try {
      await checkAdminSession(token.trim())
      onSignedIn(token.trim())
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setChecking(false)
    }
  }

  return (
    <main className="login">
      <form className="card login-card" onSubmit={submit}>
        <ThemeToggle />
        <BrandMark size={112} />
        <p className="login-brand">GeoAlertaBot</p>
        <h1>Panel de administración</h1>
        <p className="muted">Ingresa el token de administrador configurado en el servidor.</p>
        <label>
          Token
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            required
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={checking || !token.trim()}>
          Ingresar
        </button>
      </form>
    </main>
  )
}

function ScenarioCard({
  token,
  onAccessError,
  onApplied,
}: {
  token: string
  onAccessError: () => void
  onApplied: (scenario: Scenario) => void
}) {
  const [saved, setSaved] = useState<Scenario | null>(null)
  const [extraRainMm, setExtraRainMm] = useState(0)
  const [useRealMonth, setUseRealMonth] = useState(true)
  const [monthRainMm, setMonthRainMm] = useState(150)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    fetchScenario()
      .then((s) => {
        setSaved(s)
        setExtraRainMm(s.extraRainMm)
        setUseRealMonth(s.monthRainMm === null)
        if (s.monthRainMm !== null) setMonthRainMm(s.monthRainMm)
      })
      .catch(() => setStatus('No se pudo leer el escenario actual'))
  }, [])

  async function apply(next: Scenario) {
    try {
      await putAdminScenario(token, next)
      setSaved(next)
      onApplied(next)
      setStatus('Escenario aplicado: el mapa público ya lo muestra.')
    } catch (e: unknown) {
      if (e instanceof AdminAccessError) onAccessError()
      setStatus(e instanceof Error ? e.message : String(e))
    }
  }

  const draft: Scenario = { extraRainMm, monthRainMm: useRealMonth ? null : monthRainMm }
  const changed =
    saved !== null && (saved.extraRainMm !== draft.extraRainMm || saved.monthRainMm !== draft.monthRainMm)

  return (
    <section className="card">
      <h2>Escenario de lluvia de la demostración</h2>
      <p className="muted small">
        El mapa público muestra este escenario y los reportes nuevos se comparan con él.
      </p>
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
        <input type="checkbox" checked={useRealMonth} onChange={(e) => setUseRealMonth(e.target.checked)} />
        Usar la lluvia real del último mes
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
      <div className="row">
        <button type="button" className="primary" disabled={!changed} onClick={() => apply(draft)}>
          Aplicar escenario
        </button>
        <button
          type="button"
          onClick={() => {
            setExtraRainMm(0)
            setUseRealMonth(true)
            apply({ extraRainMm: 0, monthRainMm: null })
          }}
        >
          Volver al pronóstico real
        </button>
      </div>
      {status && (
        <p className="muted small" role="status">
          {status}
        </p>
      )}
    </section>
  )
}

function ScoreBars({ report }: { report: AdminReport }) {
  const entries = Object.entries(report.scores).sort(([, a], [, b]) => (b ?? 0) - (a ?? 0))
  if (entries.length === 0) {
    return <p className="muted small">Este reporte no guardó las probabilidades por clase.</p>
  }
  return (
    <ul className="scores">
      {entries.map(([label, value]) => (
        <li key={label}>
          <span>{LABEL_TEXT[label as keyof typeof LABEL_TEXT] ?? label}</span>
          <span className="bar">
            <span style={{ width: `${Math.round((value ?? 0) * 100)}%` }} />
          </span>
          <span>{Math.round((value ?? 0) * 100)} %</span>
        </li>
      ))}
    </ul>
  )
}

/** What else changes when a report is deleted, besides losing the report and its photo. */
function deleteConsequence(report: AdminReport): string {
  if (report.trust === 'sospechoso') return 'Solo lo ves tú; se borra junto con su foto.'
  return report.label === 'derrumbe' || report.label === 'inundacion'
    ? 'Es público: desaparecerá del mapa y dejará de subir el riesgo de las cuadras cercanas.'
    : 'Es público: desaparecerá del mapa y de las alertas recientes.'
}

function NoteEditor({
  token,
  report,
  onSaved,
  onAccessError,
}: {
  token: string
  report: AdminReport
  onSaved: (report: AdminReport) => void
  onAccessError: () => void
}) {
  const [draft, setDraft] = useState(report.note)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const changed = draft.trim() !== report.note

  async function save(note: string) {
    setSaving(true)
    setStatus(null)
    try {
      const updated = await putAdminNote(token, report.id, note)
      setDraft(updated.note)
      onSaved(updated)
      setStatus(updated.note ? 'Nota guardada.' : 'Nota eliminada.')
    } catch (e: unknown) {
      if (e instanceof AdminAccessError) onAccessError()
      setStatus(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="note-editor"
      onSubmit={(event) => {
        event.preventDefault()
        save(draft)
      }}
    >
      <label htmlFor={`note-${report.id}`}>
        <h3>Nota del administrador</h3>
      </label>
      <textarea
        id={`note-${report.id}`}
        value={draft}
        maxLength={MAX_NOTE_LENGTH}
        rows={3}
        placeholder="Por ejemplo: verificado en campo, foto duplicada, ya atendido por bomberos..."
        onChange={(e) => {
          setDraft(e.target.value)
          setStatus(null)
        }}
      />
      <div className="note-meta muted small">
        <span>
          Privada: no aparece en el mapa público
          {report.note_updated_at &&
            ` · editada el ${new Date(report.note_updated_at).toLocaleString('es-CO')}`}
        </span>
        <span>
          {draft.length}/{MAX_NOTE_LENGTH}
        </span>
      </div>
      <div className="row">
        <button type="submit" className="primary" disabled={saving || !changed}>
          Guardar nota
        </button>
        {report.note && (
          <button type="button" disabled={saving} onClick={() => save('')}>
            Borrar nota
          </button>
        )}
      </div>
      {status && (
        <p className="muted small" role="status">
          {status}
        </p>
      )}
    </form>
  )
}

function ReportDetail({
  token,
  report,
  onDelete,
  onNoteSaved,
  onAccessError,
}: {
  token: string
  report: AdminReport
  onDelete: () => void
  onNoteSaved: (report: AdminReport) => void
  onAccessError: () => void
}) {
  const created = new Date(report.created_at).toLocaleString('es-CO')
  const scenario =
    report.scenario_extra_rain_mm > 0 || report.scenario_month_rain_mm !== null
      ? `${report.scenario_extra_rain_mm} mm extra` +
        (report.scenario_month_rain_mm !== null ? ` · ${report.scenario_month_rain_mm} mm el mes anterior` : '')
      : 'Pronóstico real'
  return (
    <article className="card detail" aria-label={`Reporte ${report.id}`}>
      <AdminPhoto token={token} report={report} className="detail-photo" />
      <header className="detail-head">
        <h2>
          {report.label !== 'ninguno' && <EventIcon label={report.label} />}
          {LABEL_TEXT[report.label]} · reporte #{report.id}
        </h2>
        <span className={`trust trust-${report.trust}`}>{TRUST_TEXT[report.trust]}</span>
      </header>
      {report.suspicion_reason && <p className="suspicion">{report.suspicion_reason}</p>}
      <dl className="facts">
        <dt>Resultado</dt>
        <dd>
          <ResultChip result={report.result} />
        </dd>
        <dt>Confianza</dt>
        <dd>{formatConfidence(report.confidence)}</dd>
        <dt>Gravedad estimada</dt>
        <dd>{report.severity ? SEVERITY_TEXT[report.severity] : '—'}</dd>
        <dt>Riesgo previsto en la cuadra</dt>
        <dd>
          <LevelChip level={report.predicted_level} />
        </dd>
        <dt>Escenario al reportar</dt>
        <dd>{scenario}</dd>
        <dt>Barrio y cuadra</dt>
        <dd>
          {report.barrio} · {report.cell_id}
        </dd>
        <dt>Ubicación enviada</dt>
        <dd>
          {report.lat !== null && report.lon !== null
            ? `${report.lat.toFixed(5)}, ${report.lon.toFixed(5)}`
            : 'Solo el barrio'}
        </dd>
        <dt>Origen</dt>
        <dd>{report.source === 'telegram' ? 'Telegram' : 'Formulario web'}</dd>
        <dt>Fecha</dt>
        <dd>{created}</dd>
      </dl>
      <h3>Probabilidad por clase</h3>
      <ScoreBars report={report} />
      <NoteEditor
        key={report.id}
        token={token}
        report={report}
        onSaved={onNoteSaved}
        onAccessError={onAccessError}
      />
      <div className="detail-danger">
        <button type="button" className="danger" onClick={onDelete}>
          Eliminar reporte
        </button>
        <span className="muted small">{deleteConsequence(report)}</span>
      </div>
    </article>
  )
}

function ConfirmDelete({
  report,
  onCancel,
  onConfirm,
  busy,
}: {
  report: AdminReport
  onCancel: () => void
  onConfirm: () => void
  busy: boolean
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])
  return (
    <div className="modal-backdrop" role="presentation" onClick={onCancel}>
      <div
        className="modal card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-title">¿Eliminar el reporte #{report.id}?</h2>
        {report.trust === 'confiable' && <p className="suspicion">{deleteConsequence(report)}</p>}
        <p>
          Se borran el reporte, su foto y su nota del servidor. Esta acción no se puede deshacer.
        </p>
        <div className="row">
          <button type="button" onClick={onCancel} disabled={busy}>
            Cancelar
          </button>
          <button type="button" className="danger" onClick={onConfirm} disabled={busy}>
            Eliminar
          </button>
        </div>
      </div>
    </div>
  )
}

type View = 'resumen' | 'reportes' | 'escenario'
type Range = '7' | '30' | 'todo'

const VIEWS: { view: View; text: string; icon: UiIconName }[] = [
  { view: 'resumen', text: 'Resumen', icon: 'grid' },
  { view: 'reportes', text: 'Reportes', icon: 'list' },
  { view: 'escenario', text: 'Escenario de lluvia', icon: 'rain' },
]

const RANGE_TEXT: Record<Range, string> = {
  '7': 'Últimos 7 días',
  '30': 'Últimos 30 días',
  todo: 'Todo el historial',
}

const DAY_MS = 24 * 60 * 60 * 1000
const PUBLIC_TTL_MS = 72 * 60 * 60 * 1000
const MAX_TREND_DAYS = 90
const RECENT_ACTIVITY = 5

const TYPE_COLORS: Record<AdminReport['label'], string> = {
  derrumbe: '#8a5a2b',
  inundacion: '#1f78c8',
  incendio: '#d9481c',
  ninguno: '#9aa5a0',
}

function viewFromHash(): View {
  const hash = window.location.hash.slice(1)
  return VIEWS.some((v) => v.view === hash) ? (hash as View) : 'resumen'
}

function dayKey(date: Date): string {
  return date.toLocaleDateString('en-CA')
}

function trendPoints(reports: AdminReport[], days: number, now: number): TrendPoint[] {
  const perDay = new Map<string, number>()
  for (const r of reports) {
    const key = dayKey(new Date(r.created_at))
    perDay.set(key, (perDay.get(key) ?? 0) + 1)
  }
  const short = days <= 7
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(now - (days - 1 - i) * DAY_MS)
    const key = dayKey(date)
    const label = short
      ? date.toLocaleDateString('es-CO', { weekday: 'short' }).replace('.', '')
      : date.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }).replace('.', '')
    return { key, label, value: perDay.get(key) ?? 0 }
  })
}

function Kpi({
  icon,
  tone,
  value,
  label,
  note,
  onClick,
}: {
  icon: UiIconName
  tone: 'green' | 'blue' | 'amber' | 'red'
  value: string | number
  label: string
  note: string
  onClick?: () => void
}) {
  const body = (
    <>
      <span className={`kpi-icon kpi-${tone}`}>
        <UiIcon name={icon} />
      </span>
      <span className="kpi-text">
        <b>{value}</b>
        <span>{label}</span>
        <small>{note}</small>
      </span>
    </>
  )
  return onClick ? (
    <button type="button" className="card kpi kpi-button" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="card kpi">{body}</div>
  )
}

function Overview({
  token,
  data,
  risk,
  barrios,
  onOpenReport,
  onReviewSuspicious,
  onEditScenario,
}: {
  token: string
  data: AdminReportList | null
  risk: RiskResponse | null
  barrios: Barrios | null
  onOpenReport: (report: AdminReport) => void
  onReviewSuspicious: () => void
  onEditScenario: () => void
}) {
  const [range, setRange] = useState<Range>('7')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])

  const all = useMemo(() => data?.reports ?? [], [data])
  const inRange = useMemo(() => {
    if (range === 'todo') return all
    const cutoff = now - Number(range) * DAY_MS
    return all.filter((r) => new Date(r.created_at).getTime() >= cutoff)
  }, [all, range, now])

  const reliable = inRange.filter((r) => r.trust === 'confiable').length
  const suspicious = inRange.length - reliable
  const lastDay = inRange.filter((r) => new Date(r.created_at).getTime() >= now - DAY_MS).length

  const cellTotals = useMemo(() => {
    const totals: Record<Level, number> = { alto: 0, medio: 0, bajo: 0 }
    for (const counts of Object.values(risk?.summary ?? {})) {
      for (const level of Object.keys(totals) as Level[]) totals[level] += counts[level] ?? 0
    }
    return totals
  }, [risk])
  const cellCount = cellTotals.alto + cellTotals.medio + cellTotals.bajo

  const segments: Segment[] = (['derrumbe', 'inundacion', 'incendio', 'ninguno'] as const).map((label) => ({
    key: label,
    label: LABEL_TEXT[label],
    value: inRange.filter((r) => r.label === label).length,
    color: TYPE_COLORS[label],
  }))

  const trendDays = useMemo(() => {
    if (range !== 'todo') return Number(range)
    const oldest = all.reduce((min, r) => Math.min(min, new Date(r.created_at).getTime()), now)
    return Math.min(MAX_TREND_DAYS, Math.max(7, Math.ceil((now - oldest) / DAY_MS) + 1))
  }, [range, all, now])
  const trend = useMemo(() => trendPoints(inRange, trendDays, now), [inRange, trendDays, now])

  const mapReports = useMemo(
    () =>
      all
        .filter((r) => r.trust === 'confiable' && new Date(r.created_at).getTime() >= now - PUBLIC_TTL_MS)
        .map((r) => ({ ...r, photo_url: `/api/reports/${r.id}/photo` })),
    [all, now],
  )
  const recent = [...all]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, RECENT_ACTIVITY)
  const simulated = risk !== null && (risk.extra_rain_mm > 0 || risk.month_rain_mm !== null)

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Resumen general</h1>
          <p className="muted">Monitoreo y gestión de los reportes y del riesgo en Pamplona.</p>
        </div>
        <label className="range-select">
          <span className="sr-only">Periodo</span>
          <select value={range} onChange={(e) => setRange(e.target.value as Range)}>
            {(Object.keys(RANGE_TEXT) as Range[]).map((key) => (
              <option key={key} value={key}>
                {RANGE_TEXT[key]}
              </option>
            ))}
          </select>
        </label>
      </header>

      <section className="kpis" aria-label="Indicadores">
        <Kpi
          icon="list"
          tone="green"
          value={data ? inRange.length : '—'}
          label="Reportes recibidos"
          note={`${lastDay} en las últimas 24 h`}
        />
        <Kpi
          icon="shield"
          tone="blue"
          value={data ? reliable : '—'}
          label="Confiables (públicos)"
          note={inRange.length > 0 ? `${Math.round((reliable / inRange.length) * 100)} % del total` : 'Sin reportes'}
        />
        <Kpi
          icon="alert"
          tone="red"
          value={data ? suspicious : '—'}
          label="Sospechosos (ocultos)"
          note={suspicious > 0 ? 'Requieren revisión' : 'Nada pendiente'}
          onClick={onReviewSuspicious}
        />
        <Kpi
          icon="map"
          tone="amber"
          value={risk ? cellTotals.alto + cellTotals.medio : '—'}
          label="Cuadras en riesgo medio o alto"
          note={risk ? `de ${cellCount} · escenario actual` : 'Cargando...'}
        />
      </section>

      <div className="overview-grid">
        <section className="card overview-map" aria-labelledby="admin-map-title">
          <header className="card-head">
            <h2 id="admin-map-title">Mapa de reportes y riesgo</h2>
            <span className="muted small">Lo que ve el público ahora</span>
          </header>
          <div className="overview-map-frame">
            <RiskMap barrios={barrios} risk={risk} reports={mapReports} selectedCellId={null} onSelectCell={noop} />
          </div>
        </section>

        <div className="overview-side">
          <section className="card activity" aria-labelledby="activity-title">
            <header className="card-head">
              <h2 id="activity-title">Actividad reciente</h2>
              <a href="#reportes" className="see-all">
                Ver todos
              </a>
            </header>
            {recent.length > 0 ? (
              <ul className="activity-list">
                {recent.map((r) => (
                  <li key={r.id}>
                    <button type="button" className="activity-item" onClick={() => onOpenReport(r)}>
                      <AdminPhoto token={token} report={r} className="activity-thumb" />
                      <span className="activity-text">
                        <span className="activity-title">
                          <b>
                            {LABEL_TEXT[r.label]} · #{r.id}
                          </b>
                          <span className={`trust trust-${r.trust}`}>{TRUST_TEXT[r.trust]}</span>
                        </span>
                        <span className="muted small">
                          {r.barrio} · {timeAgo(r.created_at, now)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">{data ? 'Todavía no hay reportes.' : 'Cargando...'}</p>
            )}
          </section>
          <section className="card model-card" aria-labelledby="model-title">
            <header className="card-head">
              <h2 id="model-title">Modelo de riesgo</h2>
              <span className={`model-source${simulated ? ' simulated' : ''}`}>
                {simulated ? 'Simulado' : 'Pronóstico real'}
              </span>
            </header>
            {risk ? (
              <>
                <div className="model-level">
                  <RainGauge level={risk.trigger.level} />
                  <div>
                    <span className="muted small">Lluvia como detonante</span>
                    <LevelChip level={risk.trigger.level} />
                  </div>
                </div>
                <p className="muted small">
                  {Math.round(risk.rain.rain_window_mm)} mm en 3 días ·{' '}
                  {Math.round(risk.rain.rain_prev_30d_mm)} mm el último mes · alto {cellTotals.alto} · medio{' '}
                  {cellTotals.medio} · bajo {cellTotals.bajo} cuadras
                </p>
              </>
            ) : (
              <p className="muted small">Cargando el pronóstico...</p>
            )}
          </section>
        </div>

        <section className="card" aria-labelledby="types-title">
          <h2 id="types-title">Reportes por tipo</h2>
          <DonutChart segments={segments} centerLabel="reportes" />
        </section>

        <section className="card trend-card" aria-labelledby="trend-title">
          <header className="card-head">
            <h2 id="trend-title">Tendencia de reportes</h2>
            <span className="muted small">por día</span>
          </header>
          <TrendChart points={trend} />
        </section>

        <section className="card" aria-labelledby="actions-title">
          <h2 id="actions-title">Acciones rápidas</h2>
          <div className="quick-actions">
            <button type="button" className="primary" onClick={onReviewSuspicious}>
              <UiIcon name="shield" size={18} />
              Revisar sospechosos ({data?.counts.sospechoso ?? 0})
            </button>
            <button type="button" onClick={onEditScenario}>
              <UiIcon name="rain" size={18} />
              Ajustar escenario de lluvia
            </button>
            <a className="button" href="/mapa/" target="_blank" rel="noreferrer">
              <UiIcon name="external" size={18} />
              Ver mapa público
            </a>
          </div>
        </section>

      </div>
    </>
  )
}

function ReportsView({
  token,
  data,
  filter,
  onFilter,
  selectedId,
  onSelect,
  onDelete,
  onNoteSaved,
  onAccessError,
}: {
  token: string
  data: AdminReportList | null
  filter: Filter
  onFilter: (filter: Filter) => void
  selectedId: number | null
  onSelect: (id: number) => void
  onDelete: (report: AdminReport) => void
  onNoteSaved: (report: AdminReport) => void
  onAccessError: () => void
}) {
  const shown = useMemo(
    () => (data?.reports ?? []).filter((r) => filter === 'todos' || r.trust === filter),
    [data, filter],
  )
  const selected = shown.find((r) => r.id === selectedId) ?? shown[0] ?? null

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Reportes</h1>
          <p className="muted">
            Los confiables son públicos y los sospechosos solo los ves tú. Puedes anotar o eliminar
            cualquiera.
          </p>
        </div>
      </header>
      <div className="admin-grid">
        <section className="card list-card" aria-label="Lista de reportes">
          <div className="tabs" role="tablist">
            {(Object.keys(FILTER_TEXT) as Filter[]).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => onFilter(key)}
              >
                {FILTER_TEXT[key]}
                {data && <span className="tab-count">{key === 'todos' ? data.counts.total : data.counts[key]}</span>}
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="muted">{data ? 'No hay reportes en esta categoría.' : 'Cargando reportes...'}</p>
          ) : (
            <ul className="admin-list">
              {shown.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="admin-row"
                    aria-current={selected?.id === r.id}
                    onClick={() => onSelect(r.id)}
                  >
                    <AdminPhoto token={token} report={r} className="thumb" />
                    <span className="row-main">
                      <b className="row-title">
                        #{r.id} · {LABEL_TEXT[r.label]}
                        {r.note && (
                          <span className="note-flag" title={r.note}>
                            <UiIcon name="note" size={15} />
                            <span className="sr-only">Tiene nota</span>
                          </span>
                        )}
                      </b>
                      <span className="muted small">
                        {r.barrio} · {new Date(r.created_at).toLocaleString('es-CO')}
                      </span>
                    </span>
                    <span className="row-side">
                      <span className={`trust trust-${r.trust}`}>{TRUST_TEXT[r.trust]}</span>
                      <span className="muted small">{formatConfidence(r.confidence)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="admin-side">
          {selected ? (
            <ReportDetail
              token={token}
              report={selected}
              onDelete={() => onDelete(selected)}
              onNoteSaved={onNoteSaved}
              onAccessError={onAccessError}
            />
          ) : (
            <section className="card">
              <p className="muted">Selecciona un reporte para ver su información.</p>
            </section>
          )}
        </div>
      </div>
    </>
  )
}

function Dashboard({ token, onSignOut }: { token: string; onSignOut: () => void }) {
  const [view, setView] = useState<View>(viewFromHash)
  const [data, setData] = useState<AdminReportList | null>(null)
  const [barrios, setBarrios] = useState<Barrios | null>(null)
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [risk, setRisk] = useState<RiskResponse | null>(null)
  const [filter, setFilter] = useState<Filter>('sospechoso')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [toDelete, setToDelete] = useState<AdminReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    const onHash = () => setView(viewFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const load = () =>
      fetchAdminReports(token, controller.signal)
        .then(setData)
        .catch((e: unknown) => {
          if (controller.signal.aborted) return
          if (e instanceof AdminAccessError) onSignOut()
          else setMessage(e instanceof Error ? e.message : String(e))
        })
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [token, onSignOut, reloads])

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([fetchBarrios(controller.signal), fetchScenario(controller.signal)])
      .then(([b, s]) => {
        setBarrios(b)
        setScenario(s)
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setMessage(e instanceof Error ? e.message : String(e))
      })
    return () => controller.abort()
  }, [])

  const reliableCount = data?.counts.confiable ?? 0
  useEffect(() => {
    if (!scenario) return
    const controller = new AbortController()
    fetchRisk(scenario, controller.signal)
      .then(setRisk)
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setMessage(e instanceof Error ? e.message : String(e))
      })
    return () => controller.abort()
  }, [scenario, reliableCount])

  function go(next: View) {
    window.location.hash = next
    setView(next)
  }

  function reviewSuspicious() {
    setFilter('sospechoso')
    setSelectedId(null)
    go('reportes')
  }

  function openReport(report: AdminReport) {
    setFilter('todos')
    setSelectedId(report.id)
    go('reportes')
  }

  function noteSaved(updated: AdminReport) {
    setData((current) =>
      current
        ? { ...current, reports: current.reports.map((r) => (r.id === updated.id ? updated : r)) }
        : current,
    )
  }

  async function confirmDelete() {
    if (!toDelete) return
    setBusy(true)
    try {
      await deleteAdminReport(token, toDelete.id)
      setMessage(`Reporte #${toDelete.id} eliminado.`)
      setToDelete(null)
      setSelectedId(null)
      setReloads((n) => n + 1)
    } catch (e: unknown) {
      if (e instanceof AdminAccessError) onSignOut()
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="admin">
      <aside className="sidebar" aria-label="Navegación del panel">
        <a className="sidebar-brand" href="#resumen" onClick={() => setView('resumen')}>
          <BrandMark />
          <span>
            <b>GeoAlertaBot</b>
            <small>Panel administrativo</small>
          </span>
        </a>
        <ThemeToggle />
        <nav className="sidebar-nav">
          {VIEWS.map((item) => (
            <a
              key={item.view}
              href={`#${item.view}`}
              className={view === item.view ? 'active' : undefined}
              aria-current={view === item.view ? 'page' : undefined}
              onClick={() => setView(item.view)}
            >
              <UiIcon name={item.icon} size={18} />
              <span>{item.text}</span>
              {item.view === 'reportes' && (data?.counts.sospechoso ?? 0) > 0 && (
                <span className="nav-badge" aria-label={`${data?.counts.sospechoso} sospechosos`}>
                  {data?.counts.sospechoso}
                </span>
              )}
            </a>
          ))}
          <a href="/mapa/" target="_blank" rel="noreferrer">
            <UiIcon name="external" size={18} />
            <span>Mapa público</span>
          </a>
        </nav>
        <div className="sidebar-user">
          <span className="avatar" aria-hidden="true">
            A
          </span>
          <span>
            <b>Administrador</b>
            <small>Sesión de este navegador</small>
          </span>
          <button type="button" className="icon-button" onClick={onSignOut} aria-label="Cerrar sesión" title="Cerrar sesión">
            <UiIcon name="logout" size={18} />
          </button>
        </div>
      </aside>

      <main className="admin-main">
        {message && (
          <p className="notice" role="status">
            {message}
            <button type="button" className="notice-close" onClick={() => setMessage(null)} aria-label="Cerrar aviso">
              ×
            </button>
          </p>
        )}

        {view === 'resumen' && (
          <Overview
            token={token}
            data={data}
            risk={risk}
            barrios={barrios}
            onOpenReport={openReport}
            onReviewSuspicious={reviewSuspicious}
            onEditScenario={() => go('escenario')}
          />
        )}

        {view === 'reportes' && (
          <ReportsView
            token={token}
            data={data}
            filter={filter}
            onFilter={(next) => {
              setFilter(next)
              setSelectedId(null)
            }}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onDelete={setToDelete}
            onNoteSaved={noteSaved}
            onAccessError={onSignOut}
          />
        )}

        {view === 'escenario' && (
          <>
            <header className="page-head">
              <div>
                <h1>Escenario de lluvia</h1>
                <p className="muted">
                  Simula más lluvia para la demostración; el mapa público y los reportes nuevos usan este
                  escenario.
                </p>
              </div>
            </header>
            <div className="scenario-layout">
              <ScenarioCard token={token} onAccessError={onSignOut} onApplied={setScenario} />
              {risk && (
                <section className="card model-card">
                  <h2>Resultado con el escenario actual</h2>
                  <div className="model-level">
                    <RainGauge level={risk.trigger.level} />
                    <div>
                      <span className="muted small">Lluvia como detonante</span>
                      <LevelChip level={risk.trigger.level} />
                    </div>
                  </div>
                  <p className="muted small">
                    {Math.round(risk.rain.rain_window_mm)} mm en 3 días ·{' '}
                    {Math.round(risk.rain.rain_prev_30d_mm)} mm el último mes
                  </p>
                </section>
              )}
            </div>
          </>
        )}
      </main>

      {toDelete && (
        <ConfirmDelete
          report={toDelete}
          busy={busy}
          onCancel={() => setToDelete(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  )
}

export default function AdminApp() {
  const [token, setToken] = useState<string | null>(readToken)

  const signOut = useCallback(() => {
    storeToken(null)
    setToken(null)
  }, [])

  if (!token) {
    return (
      <Login
        onSignedIn={(t) => {
          storeToken(t)
          setToken(t)
        }}
      />
    )
  }
  return <Dashboard token={token} onSignOut={signOut} />
}

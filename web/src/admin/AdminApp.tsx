import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AdminAccessError,
  checkAdminSession,
  deleteAdminReport,
  fetchAdminPhoto,
  fetchAdminReports,
  fetchScenario,
  putAdminScenario,
  type AdminReport,
  type AdminReportList,
  type Scenario,
  type Trust,
} from '../api'
import { LevelChip, ResultChip } from '../components'
import { BrandMark, EventIcon } from '../icons'
import { formatConfidence, LABEL_TEXT, SEVERITY_TEXT, TRUST_TEXT } from '../labels'

const TOKEN_KEY = 'vigia-admin-token'
const REFRESH_MS = 10000

type Filter = 'todos' | Trust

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
        <BrandMark size={44} />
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

function ScenarioCard({ token, onAccessError }: { token: string; onAccessError: () => void }) {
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

function ReportDetail({
  token,
  report,
  onDelete,
}: {
  token: string
  report: AdminReport
  onDelete: () => void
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
      {report.trust === 'sospechoso' ? (
        <button type="button" className="danger" onClick={onDelete}>
          Eliminar reporte sospechoso
        </button>
      ) : (
        <p className="muted small">Los reportes confiables son públicos y no se pueden eliminar desde aquí.</p>
      )}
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
        <p>
          Se borran el reporte y su foto del servidor. Esta acción no se puede deshacer.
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

function Dashboard({ token, onSignOut }: { token: string; onSignOut: () => void }) {
  const [data, setData] = useState<AdminReportList | null>(null)
  const [filter, setFilter] = useState<Filter>('sospechoso')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [toDelete, setToDelete] = useState<AdminReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const [reloads, setReloads] = useState(0)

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

  const shown = useMemo(
    () => (data?.reports ?? []).filter((r) => filter === 'todos' || r.trust === filter),
    [data, filter],
  )
  const selected = shown.find((r) => r.id === selectedId) ?? shown[0] ?? null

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
      <header className="topbar">
        <a className="brand" href="/admin/">
          <BrandMark />
          <span>
            <b>Vigía</b>
            <small>Panel de administración</small>
          </span>
        </a>
        <nav aria-label="Acciones">
          <a href="/" target="_blank" rel="noreferrer">
            Ver mapa público
          </a>
          <button type="button" onClick={onSignOut}>
            Cerrar sesión
          </button>
        </nav>
      </header>

      <main className="admin-main">
        <section className="stats" aria-label="Resumen">
          <div className="card stat">
            <b>{data?.counts.total ?? '—'}</b>
            <span>Reportes guardados</span>
          </div>
          <div className="card stat stat-ok">
            <b>{data?.counts.confiable ?? '—'}</b>
            <span>Confiables (públicos)</span>
          </div>
          <div className="card stat stat-warn">
            <b>{data?.counts.sospechoso ?? '—'}</b>
            <span>Sospechosos (ocultos)</span>
          </div>
        </section>

        {message && (
          <p className="notice" role="status">
            {message}
          </p>
        )}

        <div className="admin-grid">
          <section className="card list-card" aria-label="Reportes">
            <div className="tabs" role="tablist">
              {(Object.keys(FILTER_TEXT) as Filter[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={filter === key}
                  onClick={() => {
                    setFilter(key)
                    setSelectedId(null)
                  }}
                >
                  {FILTER_TEXT[key]}
                </button>
              ))}
            </div>
            {shown.length === 0 ? (
              <p className="muted">
                {data ? 'No hay reportes en esta categoría.' : 'Cargando reportes...'}
              </p>
            ) : (
              <ul className="admin-list">
                {shown.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      className="admin-row"
                      aria-current={selected?.id === r.id}
                      onClick={() => setSelectedId(r.id)}
                    >
                      <AdminPhoto token={token} report={r} className="thumb" />
                      <span className="row-main">
                        <b>
                          #{r.id} · {LABEL_TEXT[r.label]}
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
              <ReportDetail token={token} report={selected} onDelete={() => setToDelete(selected)} />
            ) : (
              <section className="card">
                <p className="muted">Selecciona un reporte para ver su información.</p>
              </section>
            )}
            <ScenarioCard token={token} onAccessError={onSignOut} />
          </div>
        </div>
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

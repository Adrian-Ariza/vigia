import { useEffect, useState, type FormEvent } from 'react'
import { postReport, type Barrios, type Level, type Report } from './api'
import { BrandMark, UiIcon, type UiIconName } from './icons'
import { LEVEL_TEXT, RESULT_TEXT } from './labels'
import { ThemeToggle } from './ThemeToggle'

type SitePage = 'inicio' | 'mapa'

const SITE_LINKS: { page: SitePage | null; href: string; text: string; icon: UiIconName }[] = [
  { page: 'inicio', href: '/', text: 'Inicio', icon: 'home' },
  { page: 'mapa', href: '/mapa/', text: 'Mapa', icon: 'map' },
  { page: null, href: '/#alertas', text: 'Alertas', icon: 'bell' },
]

/** Top bar of the public pages: the home page and the full map. */
export function SiteHeader({ current, onAlerts, alertsOpen = false }: { current: SitePage; onAlerts?: () => void; alertsOpen?: boolean }) {
  return (
    <header className="topbar">
      <a className="brand" href="/">
        <BrandMark />
        <span>
          <b>GeoAlertaBot</b>
          <small>Vigía · riesgos ambientales en Pamplona</small>
        </span>
      </a>
      <nav aria-label="Secciones">
        <ThemeToggle />
        {SITE_LINKS.map((link) => link.icon === 'bell' && onAlerts ? (
          <button key={link.href} type="button" className="nav-alerts" onClick={onAlerts}
            aria-label="Alertas" aria-haspopup="dialog" aria-expanded={alertsOpen} aria-controls="map-alerts">
            <UiIcon name="bell" size={18} /><span className="nav-text">Alertas</span>
          </button>
        ) : (
          <a
            key={link.href}
            href={link.href}
            className={link.page === current ? 'nav-active' : undefined}
            aria-current={link.page === current ? 'page' : undefined}
            aria-label={link.text}
          >
            <UiIcon name={link.icon} size={18} />
            <span className="nav-text">{link.text}</span>
          </a>
        ))}
        <a href={current === 'mapa' ? '#reportar' : '/#reportar'} className="nav-cta" aria-label="Reportar">
          <UiIcon name="send" size={18} />
          <span className="cta-text">Reportar</span>
        </a>
      </nav>
    </header>
  )
}

export function LevelChip({ level }: { level: Level }) {
  return <span className={`chip chip-${level}`}>{LEVEL_TEXT[level]}</span>
}

export function ResultChip({ result }: { result: Report['result'] }) {
  return <span className={`chip result-${result}`}>{RESULT_TEXT[result]}</span>
}

export function WebReportForm({ barrios }: { barrios: Barrios }) {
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
      <button type="submit" className="primary" disabled={!file || sending}>
        Enviar reporte
      </button>
      {status && (
        <p className="muted" role="status">
          {status}
        </p>
      )}
    </form>
  )
}

export function BotPoster({ botUrl }: { botUrl: string }) {
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!expanded) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])

  return (
    <>
      <button
        type="button"
        className="bot-card"
        onClick={() => setExpanded(true)}
        aria-label="Ampliar el código QR de GeoAlertaBot"
      >
        <img src="/geoalertabot-poster.webp" alt="" />
        <span>Toca para ampliar</span>
      </button>
      {expanded && (
        <div
          className="poster-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Código QR de GeoAlertaBot"
          onClick={() => setExpanded(false)}
        >
          <img
            src="/geoalertabot-poster.webp"
            alt="Escanéame para usar GeoAlertaBot: reporta derrumbes, inundaciones e incendios en t.me/Ge0Alertabot"
          />
          <a href={botUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
            Abrir en Telegram
          </a>
        </div>
      )}
    </>
  )
}

export function RainGauge({ level }: { level: Level }) {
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

import { useRef } from 'react'
import { ArrowDown, ArrowUp, MapPin, Bell } from 'lucide-react'
import type { Report } from './api'
import { ResultChip } from './components'
import { EventIcon } from './icons'
import { LABEL_TEXT, timeAgo } from './labels'
import './alerts.css'

/** A finite, photo-first feed of real reports. Native scrolling works with touch and keyboard. */
export function AlertFeed({ reports, onShowMap }: { reports: Report[]; onShowMap?: (report: Report) => void }) {
  const feed = useRef<HTMLDivElement>(null)
  function move(direction: number) {
    const container = feed.current
    if (!container) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    container.scrollBy({ top: direction * container.clientHeight, behavior: reduced ? 'instant' : 'smooth' })
  }
  if (reports.length === 0) return (
    <div className="alerts-empty"><Bell size={30} aria-hidden="true" />
      <b>No hay alertas recientes</b><p className="muted">Los reportes confiables de las últimas 72 horas aparecerán aquí.</p>
    </div>
  )
  return (
    <div className="alert-feed-shell">
      <div ref={feed} className="alert-feed" tabIndex={0} role="region" aria-label="Reportes en tarjetas verticales"
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return
          if (['ArrowDown', 'PageDown', 'ArrowUp', 'PageUp'].includes(event.key)) {
            event.preventDefault()
            move(['ArrowDown', 'PageDown'].includes(event.key) ? 1 : -1)
          }
        }}>
        {reports.map((report, index) => (
          <article key={report.id} className="alert-slide" aria-label={`Reporte ${index + 1} de ${reports.length}: ${LABEL_TEXT[report.label]} en ${report.barrio}`}>
            <img src={report.photo_url} alt={`Foto del reporte de ${LABEL_TEXT[report.label].toLowerCase()} en ${report.barrio}`} loading="lazy" />
            <span className="alert-slide-count">{index + 1} / {reports.length}</span>
            <div className="alert-slide-info">
              <ResultChip result={report.result} />
              <h3>{report.label !== 'ninguno' && <EventIcon label={report.label} size={28} />}{LABEL_TEXT[report.label]}</h3>
              <p><MapPin size={16} aria-hidden="true" />{report.barrio} · {timeAgo(report.created_at)}</p>
              {onShowMap ? <button type="button" className="alert-map-action" onClick={() => onShowMap(report)}>Ver en el mapa</button>
                : <a className="alert-map-action" href="/mapa/#reportes">Ver en el mapa</a>}
            </div>
          </article>
        ))}
      </div>
      <div className="alert-feed-controls">
        <span>{reports.length > 1 ? 'Desliza para ver más reportes' : 'Estás al día · 1 reporte reciente'}</span>
        {reports.length > 1 && <div>
          <button type="button" aria-label="Reporte anterior" onClick={() => move(-1)}><ArrowUp size={18} /></button>
          <button type="button" aria-label="Reporte siguiente" onClick={() => move(1)}><ArrowDown size={18} /></button>
        </div>}
      </div>
    </div>
  )
}

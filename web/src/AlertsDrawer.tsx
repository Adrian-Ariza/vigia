import { useEffect, useRef } from 'react'
import { Bell, X } from 'lucide-react'
import type { Report } from './api'
import { AlertFeed } from './AlertFeed'

export function AlertsDrawer({ open, onClose, reports, onShowMap }: {
  open: boolean; onClose: () => void; reports: Report[]; onShowMap: (report: Report) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!open) {
      if (element.open) element.close()
      return
    }
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    element.showModal()
    return () => {
      element.close()
      document.body.style.overflow = overflow
      previous?.focus()
    }
  }, [open])
  const recent = reports.filter(r => r.label !== 'ninguno')
    .toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  return (
    <dialog ref={dialog} id="map-alerts" className="alerts-drawer" aria-labelledby="drawer-alerts-title"
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="alerts-drawer-content">
        <header className="alerts-drawer-header">
          <div><span className="alerts-eyebrow"><Bell size={15} aria-hidden="true" /> EN TU COMUNIDAD</span>
            <h2 id="drawer-alerts-title">Alertas recientes</h2><p className="muted">Últimas 72 horas · {recent.length} {recent.length === 1 ? 'reporte' : 'reportes'}</p></div>
          <button type="button" autoFocus aria-label="Cerrar alertas" onClick={onClose}><X size={22} /></button>
        </header>
        <AlertFeed reports={recent} onShowMap={onShowMap} />
      </div>
    </dialog>
  )
}

import { useEffect, useState, type FormEvent } from 'react'
import { postReport, type Barrios, type Level, type Report } from './api'
import { LEVEL_TEXT, RESULT_TEXT } from './labels'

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

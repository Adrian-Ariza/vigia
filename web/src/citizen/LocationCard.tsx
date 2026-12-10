import { useEffect, useRef, useState } from 'react'
import type { Position } from 'geojson'
import type { RiskResponse } from '../api'

const STORAGE_KEY = 'vigia.lastHighRiskLocation'
const SAVE_EVERY = 60_000
const EXPIRES_AFTER = 24 * 60 * 60_000

export interface MapPosition {
  lat: number
  lng: number
  accuracy: number
  timestamp: number
}

function insideRing({ lat, lng }: MapPosition, ring: Position[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i]
    const [previousX, previousY] = ring[j]
    if ((y > lat) !== (previousY > lat) && lng < x + (previousX - x) * (lat - y) / (previousY - y)) {
      inside = !inside
    }
  }
  return inside
}

function loadLastPosition(): MapPosition | null {
  try {
    const point = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as MapPosition | null
    if (point && [point.lat, point.lng, point.accuracy, point.timestamp].every(Number.isFinite)
      && Date.now() - point.timestamp < EXPIRES_AFTER) return point
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Location remains usable when browser storage is unavailable.
  }
  return null
}

interface Props {
  risk: RiskResponse | null
  onPosition: (position: MapPosition | null) => void
  onCenter: () => void
  onTracking: (tracking: boolean) => void
}

export function LocationCard({ risk, onPosition, onCenter, onTracking }: Props) {
  const [enabled, setEnabled] = useState(false)
  const [remember, setRemember] = useState(false)
  const [position, setPosition] = useState<MapPosition | null>(null)
  const [last, setLast] = useState(loadLastPosition)
  const [error, setError] = useState('')
  const [shareError, setShareError] = useState('')
  const centerNext = useRef(false)
  const cell = position && risk?.cells.features.find((feature) => {
    const [boundary, ...holes] = feature.geometry.coordinates
    return insideRing(position, boundary) && !holes.some((ring) => insideRing(position, ring))
  })
  const level = cell?.properties.risk_level

  useEffect(() => {
    if (!enabled) return
    if (!navigator.geolocation) return
    let active = true
    const update: PositionCallback = ({ coords, timestamp }) => {
      if (!active) return
      const point = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, timestamp }
      setPosition(point)
      onPosition(point)
      setError('')
      if (centerNext.current) {
        onCenter()
        centerNext.current = false
      }
    }
    const fail: PositionErrorCallback = (failure) => {
      if (!active) return
      if (failure.code === 1) {
        setEnabled(false)
        onTracking(false)
        setPosition(null)
        onPosition(null)
      }
      setError(failure.code === 1 ? 'Permite el acceso a tu ubicación en el navegador.' : 'No se pudo obtener una ubicación reciente.')
    }
    const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 }
    const watch = navigator.geolocation.watchPosition(update, fail, options)
    const timer = setInterval(() => navigator.geolocation.getCurrentPosition(update, fail, options), SAVE_EVERY)
    return () => {
      active = false
      clearInterval(timer)
      navigator.geolocation.clearWatch(watch)
    }
  }, [enabled, onPosition, onCenter, onTracking])

  useEffect(() => {
    if (!last) return
    const timer = setTimeout(() => {
      setLast(loadLastPosition())
    }, Math.max(0, last.timestamp + EXPIRES_AFTER - Date.now()))
    return () => clearTimeout(timer)
  }, [last])

  useEffect(() => {
    if (!enabled || !remember || level !== 'alto' || !position || error || position.accuracy > 100) return
    if (Date.now() - position.timestamp >= SAVE_EVERY || (last && position.timestamp - last.timestamp < SAVE_EVERY)) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(position))
      setLast(position)
    } catch {
      setRemember(false)
      setShareError('El navegador bloqueó el almacenamiento de la ubicación.')
    }
  }, [enabled, remember, level, position, last, error])

  function locate() {
    if (!navigator.geolocation) {
      setError('La ubicación requiere un navegador compatible y una conexión HTTPS o localhost.')
      return
    }
    if (position && !error) {
      onCenter()
      return
    }
    centerNext.current = true
    setEnabled(true)
    onTracking(true)
  }

  function stop() {
    setEnabled(false)
    setRemember(false)
    onTracking(false)
    setPosition(null)
    onPosition(null)
    setError('')
  }

  function clearLast() {
    setRemember(false)
    try {
      localStorage.removeItem(STORAGE_KEY)
      setLast(null)
      setShareError('')
    } catch {
      setShareError('No se pudo borrar la ubicación guardada.')
    }
  }

  async function share() {
    if (!last) return
    const text = `Última ubicación guardada en VIGIA: ${last.lat.toFixed(6)}, ${last.lng.toFixed(6)} (precisión ±${Math.round(last.accuracy)} m), ${new Date(last.timestamp).toLocaleString('es-CO')}.`
    try {
      if (navigator.share) await navigator.share({ text })
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text)
        setShareError('Ubicación copiada.')
      } else setShareError(text)
    } catch (failure) {
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) setShareError(text)
    }
  }

  return (
    <section className="card location-card">
      <h2>Mi ubicación</h2>
      <div className="location-actions">
        <button className="button primary" type="button" onClick={locate}>Mostrar mi ubicación</button>
        {enabled && <button className="button" type="button" onClick={stop}>Detener ubicación</button>}
      </div>
      {enabled && !position && !error && <p className="small" role="status">Buscando tu ubicación…</p>}
      {error && <p className="small" role="status">{error}</p>}
      {enabled && position && !error && (
        <p className={`location-status location-${level ?? 'unknown'}`} role={level === 'alto' ? 'alert' : 'status'}>
          {!risk ? 'Evaluando el riesgo real…'
            : position.accuracy > 100 ? 'La ubicación tiene poca precisión para evaluar tu cuadra.'
            : level === 'alto' ? 'Riesgo alto de deslizamiento en tu ubicación estimada. Si hay una emergencia, llama al 123.'
            : level === 'medio' ? 'Riesgo medio de deslizamiento en tu ubicación estimada.'
            : level === 'bajo' ? 'Riesgo bajo de deslizamiento en tu ubicación estimada.'
            : 'Tu ubicación estimada está fuera de las celdas evaluadas.'}
        </p>
      )}
      {enabled && (
        <label className="location-consent">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          Guardar mi última ubicación en riesgo alto
        </label>
      )}
      {(enabled || last) && <p className="muted small">Se actualiza como máximo una vez por minuto con el mapa abierto. Se guarda durante 24 horas en este navegador. Tú decides si la compartes.</p>}
      {last && (
        <div className="location-actions">
          <button className="button" type="button" onClick={() => void share()}>Compartir ubicación guardada</button>
          <button className="button" type="button" onClick={clearLast}>Borrar</button>
        </div>
      )}
      {shareError && <p className="small" role="status">{shareError}</p>}
    </section>
  )
}

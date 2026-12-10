import { useEffect, useRef } from 'react'
import L from 'leaflet'
import type { Barrios, Level, Report, RiskResponse } from './api'
import { LABEL_TEXT, RESULT_TEXT } from './labels'

const LEVEL_COLORS: Record<Level, string> = {
  bajo: '#2E7D4F',
  medio: '#F2C14E',
  alto: '#B3361F',
}

const PAMPLONA_CENTER: L.LatLngExpression = [7.3765, -72.6495]
const MAX_ZOOM = 19
// Esri has real imagery of Pamplona up to zoom 18; above that it returns placeholder tiles,
// so zoom-18 tiles are enlarged instead of requesting missing ones.
const SATELLITE_NATIVE_ZOOM = 18

interface Props {
  barrios: Barrios | null
  risk: RiskResponse | null
  reports: Report[]
  selectedCellId: string | null
  onSelectCell: (cellId: string) => void
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

function reportPopup(report: Report): string {
  const when = new Date(report.created_at).toLocaleString('es-CO')
  return `
    <div class="report-popup">
      <img src="${escapeHtml(report.photo_url)}" alt="Foto del reporte en ${escapeHtml(report.barrio)}" />
      <p><b>${LABEL_TEXT[report.label]}</b> · ${escapeHtml(report.barrio)}</p>
      <p><span class="chip result-${report.result}">${RESULT_TEXT[report.result]}</span>
         confianza ${report.confidence >= 0.995 ? '>99' : Math.round(report.confidence * 100)} %</p>
      <p class="muted">${escapeHtml(when)}</p>
    </div>`
}

export function RiskMap({ barrios, risk, reports, selectedCellId, onSelectCell }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const barrioLayerRef = useRef<L.GeoJSON | null>(null)
  const cellLayerRef = useRef<L.GeoJSON | null>(null)
  const reportLayerRef = useRef<L.LayerGroup | null>(null)
  const onSelectRef = useRef(onSelectCell)

  useEffect(() => {
    onSelectRef.current = onSelectCell
  }, [onSelectCell])

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = L.map(containerRef.current, { zoomControl: true, maxZoom: MAX_ZOOM }).setView(
      PAMPLONA_CENTER,
      15,
    )
    const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: MAX_ZOOM,
      attribution: '&copy; colaboradores de OpenStreetMap',
    })
    const satellite = L.layerGroup([
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: MAX_ZOOM,
          maxNativeZoom: SATELLITE_NATIVE_ZOOM,
          attribution: 'Imágenes &copy; Esri, Maxar, Earthstar Geographics',
        },
      ),
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: MAX_ZOOM, maxNativeZoom: SATELLITE_NATIVE_ZOOM },
      ),
    ])
    satellite.addTo(map)
    L.control.layers({ Satélite: satellite, Calles: streets }, {}, { position: 'topright' }).addTo(map)
    reportLayerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !barrios) return
    barrioLayerRef.current?.remove()
    const layer = L.geoJSON(barrios, {
      style: { color: '#FBFAF6', weight: 2, fill: false, dashArray: '6 4' },
      onEachFeature: (feature, featureLayer) => {
        featureLayer.bindTooltip(feature.properties.name, {
          permanent: true,
          direction: 'center',
          className: 'barrio-label',
        })
      },
    }).addTo(map)
    barrioLayerRef.current = layer
    map.fitBounds(layer.getBounds(), { padding: [40, 40] })
  }, [barrios])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !risk) return
    cellLayerRef.current?.remove()
    const layer = L.geoJSON(risk.cells, {
      style: (feature) => {
        const props = feature?.properties
        const level = props?.risk_level as Level
        const selected = props?.cell_id === selectedCellId
        return {
          color: selected || props?.reported_event ? '#13211C' : LEVEL_COLORS[level],
          weight: selected || props?.reported_event ? 3 : props?.raised_by_report ? 2 : 0.5,
          dashArray: props?.raised_by_report ? '4 3' : undefined,
          fillColor: LEVEL_COLORS[level],
          fillOpacity: props?.reported_event ? 0.8 : level === 'bajo' ? 0.25 : 0.55,
        }
      },
      onEachFeature: (feature, featureLayer) => {
        const props = feature.properties
        const note = props.reported_event
          ? ' · evento reportado'
          : props.raised_by_report
            ? ' · subió por un reporte cercano'
            : ''
        featureLayer.on('click', () => onSelectRef.current(props.cell_id))
        featureLayer.bindTooltip(`Riesgo ${props.risk_level}${note}`, { sticky: true })
      },
    }).addTo(map)
    cellLayerRef.current = layer
    barrioLayerRef.current?.bringToFront()
  }, [risk, selectedCellId])

  useEffect(() => {
    const group = reportLayerRef.current
    if (!group || !risk) return
    group.clearLayers()
    const centers = new Map<string, L.LatLng>()
    for (const feature of risk.cells.features) {
      centers.set(feature.properties.cell_id, L.geoJSON(feature).getBounds().getCenter())
    }
    for (const report of reports) {
      const center = centers.get(report.cell_id)
      if (!center || report.result === 'sin_evento') continue
      const icon = L.divIcon({
        className: `report-pin result-${report.result}`,
        html: '<span>!</span>',
        iconSize: [26, 26],
      })
      L.marker(center, { icon, title: `${LABEL_TEXT[report.label]} en ${report.barrio}` })
        .bindPopup(reportPopup(report), { maxWidth: 260 })
        .addTo(group)
    }
  }, [reports, risk])

  return <div ref={containerRef} className="map" role="region" aria-label="Mapa de riesgo" />
}

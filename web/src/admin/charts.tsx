export interface Segment {
  key: string
  label: string
  value: number
  color: string
}

const RADIUS = 40
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export function DonutChart({ segments, centerLabel }: { segments: Segment[]; centerLabel: string }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0)
  const summary = segments.map((s) => `${s.label}: ${s.value}`).join(', ')
  const arcs = segments
    .filter((s) => s.value > 0)
    .map((s, i, shown) => ({
      ...s,
      length: total > 0 ? (s.value / total) * CIRCUMFERENCE : 0,
      offset: shown.slice(0, i).reduce((sum, prev) => sum + (prev.value / total) * CIRCUMFERENCE, 0),
    }))
  return (
    <div className="donut">
      <svg viewBox="0 0 100 100" role="img" aria-label={`${total} ${centerLabel}. ${summary}`}>
        <circle className="donut-track" cx="50" cy="50" r={RADIUS} />
        {arcs.map((arc) => (
          <circle
            key={arc.key}
            cx="50"
            cy="50"
            r={RADIUS}
            stroke={arc.color}
            strokeDasharray={`${arc.length} ${CIRCUMFERENCE - arc.length}`}
            strokeDashoffset={-arc.offset}
            transform="rotate(-90 50 50)"
          />
        ))}
        <text x="50" y="49" className="donut-total">
          {total}
        </text>
        <text x="50" y="62" className="donut-caption">
          {centerLabel}
        </text>
      </svg>
      <ul className="donut-legend">
        {segments.map((s) => (
          <li key={s.key}>
            <i style={{ background: s.color }} />
            <span>{s.label}</span>
            <b>{s.value}</b>
            <span className="muted small">{total > 0 ? `${Math.round((s.value / total) * 100)} %` : '—'}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export interface TrendPoint {
  key: string
  label: string
  value: number
}

const WIDTH = 420
const HEIGHT = 170
const PAD = { top: 14, right: 12, bottom: 24, left: 26 }

export function TrendChart({ points }: { points: TrendPoint[] }) {
  const max = Math.max(1, ...points.map((p) => p.value))
  const ceiling = max <= 4 ? max : Math.ceil(max / 2) * 2
  const innerW = WIDTH - PAD.left - PAD.right
  const innerH = HEIGHT - PAD.top - PAD.bottom
  const x = (i: number) => PAD.left + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW)
  const y = (v: number) => PAD.top + innerH - (v / ceiling) * innerH
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(p.value)}`).join(' ')
  const area = `${line} L ${x(points.length - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`
  const labelEvery = Math.ceil(points.length / 8)
  const total = points.reduce((sum, p) => sum + p.value, 0)
  const peak = points.reduce((best, p) => (p.value > best.value ? p : best), points[0])
  const ticks = ceiling <= 4 ? Array.from({ length: ceiling + 1 }, (_, i) => i) : [0, ceiling / 2, ceiling]

  return (
    <svg
      className="trend"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={`${total} reportes en ${points.length} días; el día con más reportes fue ${peak?.label ?? '—'} con ${peak?.value ?? 0}.`}
    >
      {ticks.map((t) => (
        <g key={t}>
          <line className="trend-grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(t)} y2={y(t)} />
          <text className="trend-axis" x={PAD.left - 6} y={y(t) + 4} textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      <path className="trend-area" d={area} />
      <path className="trend-line" d={line} />
      {points.map((p, i) => (
        <g key={p.key}>
          <circle className="trend-dot" cx={x(i)} cy={y(p.value)} r={points.length > 14 ? 2.5 : 4}>
            <title>{`${p.label}: ${p.value} ${p.value === 1 ? 'reporte' : 'reportes'}`}</title>
          </circle>
          {i % labelEvery === 0 && (
            <text className="trend-axis" x={x(i)} y={HEIGHT - 6} textAnchor="middle">
              {p.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  )
}

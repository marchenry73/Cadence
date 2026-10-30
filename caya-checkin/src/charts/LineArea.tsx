import { useId, useState } from 'react'

export interface Point {
  label: string
  value: number
  secondary: number
  full: string
}

/**
 * Attendance over time. One series only, drawn by hand: a filled area under a
 * line, with a labelled last point and a tooltip on hover or tap.
 */
export function LineArea({ points, height = 220 }: { points: Point[]; height?: number }) {
  const gradientId = useId()
  const [active, setActive] = useState<number | null>(null)

  if (points.length === 0) {
    return <p className="chart-tip">No gatherings in this range yet.</p>
  }

  const padLeft = 36
  const padRight = 44
  const padTop = 16
  const padBottom = 28
  const width = Math.max(320, points.length * 46 + padLeft + padRight)
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const max = Math.max(...points.map((p) => p.value), 1)
  const x = (i: number) =>
    padLeft + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW)
  const y = (v: number) => padTop + plotH - (v / max) * plotH

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(p.value)}`).join(' ')
  const area = `${line} L ${x(points.length - 1)} ${padTop + plotH} L ${x(0)} ${padTop + plotH} Z`

  const ticks = [0, Math.round(max / 2), max]
  const last = points[points.length - 1]
  const shown = active !== null ? points[active] : null

  return (
    <>
      <div className="chart-scroll">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`Attendance over time. ${points.length} gatherings, highest ${max}.`}
          onMouseLeave={() => setActive(null)}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--chart)" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--grid)"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y(t) + 4}
                textAnchor="end"
                fontSize="11"
                fill="var(--faint)"
                fontFamily="var(--font-mono)"
              >
                {t}
              </text>
            </g>
          ))}

          <path d={area} fill={`url(#${gradientId})`} />
          <path d={line} fill="none" stroke="var(--chart)" strokeWidth="2.5" strokeLinejoin="round" />

          {points.map((p, i) => (
            <g key={p.full}>
              <circle
                cx={x(i)}
                cy={y(p.value)}
                r={active === i ? 5.5 : 3.5}
                fill="var(--chart)"
              />
              {/* A generous invisible target, so a fingertip can hit a data point. */}
              <rect
                x={x(i) - 22}
                y={padTop}
                width={44}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setActive(i)}
                onClick={() => setActive(i)}
              />
            </g>
          ))}

          {last ? (
            <text
              x={x(points.length - 1) + 8}
              y={y(last.value) + 4}
              fontSize="12"
              fontWeight="700"
              fill="var(--ink)"
              fontFamily="var(--font-mono)"
            >
              {last.value}
            </text>
          ) : null}

          {points.map((p, i) =>
            i === 0 || i === points.length - 1 || points.length <= 8 ? (
              <text
                key={'x' + p.full}
                x={x(i)}
                y={height - 8}
                textAnchor="middle"
                fontSize="10"
                fill="var(--faint)"
                fontFamily="var(--font-mono)"
              >
                {p.label}
              </text>
            ) : null,
          )}
        </svg>
      </div>
      <p className="chart-tip" aria-live="polite">
        {shown
          ? `${shown.full} · ${shown.value} here · ${shown.secondary} first-timer${shown.secondary === 1 ? '' : 's'}`
          : 'Hover or tap a point for that night.'}
      </p>
    </>
  )
}

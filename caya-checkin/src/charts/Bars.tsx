/** Vertical bars with the value written above each one. One series only. */
export function Bars({
  data,
  height = 200,
  label,
}: {
  data: Array<{ label: string; value: number }>
  height?: number
  label: string
}) {
  if (data.length === 0) return <p className="chart-tip">Nothing in this range yet.</p>

  const padTop = 22
  const padBottom = 26
  const barW = 34
  const gap = 14
  const width = Math.max(300, data.length * (barW + gap) + gap)
  const plotH = height - padTop - padBottom
  const max = Math.max(...data.map((d) => d.value), 1)

  return (
    <div className="chart-scroll">
      <svg width={width} height={height} role="img" aria-label={label}>
        {data.map((d, i) => {
          const h = (d.value / max) * plotH
          const x = gap + i * (barW + gap)
          const y = padTop + plotH - h
          return (
            <g key={d.label}>
              <rect x={x} y={y} width={barW} height={Math.max(h, 1)} rx="3" fill="var(--chart)" />
              <text
                x={x + barW / 2}
                y={y - 6}
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fill="var(--ink)"
                fontFamily="var(--font-mono)"
              >
                {d.value}
              </text>
              <text
                x={x + barW / 2}
                y={height - 8}
                textAnchor="middle"
                fontSize="10"
                fill="var(--faint)"
                fontFamily="var(--font-mono)"
              >
                {d.label}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** Horizontal bars for ranked lists, where the labels are names. */
export function HBars({
  data,
  label,
}: {
  data: Array<{ label: string; value: number }>
  label: string
}) {
  if (data.length === 0) return <p className="chart-tip">Nothing in this range yet.</p>

  const rowH = 28
  const labelW = 132
  const valueW = 34
  const width = 460
  const plotW = width - labelW - valueW
  const height = data.length * rowH + 8
  const max = Math.max(...data.map((d) => d.value), 1)

  return (
    <div className="chart-scroll">
      <svg width={width} height={height} role="img" aria-label={label}>
        {data.map((d, i) => {
          const y = i * rowH + 4
          const w = (d.value / max) * plotW
          return (
            <g key={d.label}>
              <text x={0} y={y + 16} fontSize="12" fill="var(--ink)">
                {d.label.length > 18 ? d.label.slice(0, 17) + '…' : d.label}
              </text>
              <rect x={labelW} y={y + 5} width={Math.max(w, 2)} height={14} rx="3" fill="var(--chart)" />
              <text
                x={labelW + Math.max(w, 2) + 6}
                y={y + 16}
                fontSize="11"
                fontWeight="700"
                fill="var(--muted)"
                fontFamily="var(--font-mono)"
              >
                {d.value}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

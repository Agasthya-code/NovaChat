import { useState } from 'react'

const HEIGHT = 120
const dayLabel = (date: string) => new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(date))

/** The top of the scale: the next round number that can be halved, so both lines show whole numbers. */
function niceTop(highest: number) {
  for (let step = 1; ; step *= 10) for (const factor of [2, 4, 10]) if (highest <= factor * step) return factor * step
}

interface Props {
  title: string
  days: { date: string; value: number }[]
  /** For one and for many, such as ['message', 'messages']. */
  unit: [string, string]
  /** Shown while no day is selected. */
  summary: string
}

/** One column for each day. Pointing at a day, or reaching it with Tab, shows its number. */
export function DayChart({ title, days, unit, summary }: Props) {
  const [shown, setShown] = useState<number | null>(null)
  const top = niceTop(Math.max(...days.map(day => day.value)))
  const valueText = (value: number) => `${value.toLocaleString('en')} ${unit[value === 1 ? 0 : 1]}`
  const day = shown === null ? undefined : days[shown]
  const labelEvery = days.length > 14 ? 10 : 6

  return (
    <section className="panel">
      <h2>{title}</h2>
      <p className="chart-readout">{day ? <><b>{valueText(day.value)}</b> on {dayLabel(day.date)}</> : summary}</p>
      <div className="chart">
        <div className="chart-scale" aria-hidden="true">{[top, top / 2, 0].map(value => <span key={value}>{value.toLocaleString('en')}</span>)}</div>
        <ul className="chart-days" onPointerLeave={() => setShown(null)}>
          {days.map((item, index) => {
            const height = item.value / top * HEIGHT
            const fromEnd = days.length - 1 - index
            return (
              <li key={item.date} tabIndex={0} aria-label={`${dayLabel(item.date)}: ${valueText(item.value)}`} onPointerEnter={() => setShown(index)} onFocus={() => setShown(index)} onBlur={() => setShown(null)}>
                {/* The column is a little taller than the picture, so only its top corners are round. */}
                <svg width="100%" height={HEIGHT} aria-hidden="true">{item.value > 0 && <rect className="chart-bar" y={HEIGHT - height} width="100%" height={height + 4} rx="4" />}</svg>
                <span>{fromEnd % labelEvery === 0 && dayLabel(item.date)}</span>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

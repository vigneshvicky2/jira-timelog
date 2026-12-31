import { animate } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { finished } from '../lib/burndown.js'
import { fmtDay } from '../lib/time.js'
import { Icon } from './ui.jsx'

const DRAW = 3.4 // seconds to draw the sprint
const PAD = { top: 14, right: 14, bottom: 26, left: 44 }
const hours = (s) => `${Math.round(s / 3600)}h`
const day = (d) => fmtDay(d, { day: 'numeric', month: 'short' })
const dayFull = (d) => fmtDay(d, { weekday: 'short', day: 'numeric', month: 'short' })
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Round axis step that puts two or three gridlines above zero. */
function stepFor(max) {
  const raw = max / 3
  const p = 10 ** Math.floor(Math.log10(raw))
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw)
}

/**
 * The finished sprint's hours left, drawn from its first day to its last with the numbers
 * counting along. onDrawn runs once the line reaches the end; after that, pointing at a day shows it.
 */
export default function Burndown({ data, onDrawn, onHold }) {
  const { points, total } = data
  const [t, setT] = useState(still() ? 1 : 0) // how much of the sprint is drawn, 0..1
  const [hover, setHover] = useState(null)
  // fills a big screen without pushing the button off a short one
  const [{ width, height }] = useState(() => ({
    width: Math.min(860, window.innerWidth - 48),
    height: Math.round(Math.max(200, Math.min(420, window.innerHeight - 430, window.innerWidth * 0.64))),
  }))
  const drawn = useRef(onDrawn)
  drawn.current = onDrawn
  useEffect(() => {
    if (still()) { drawn.current(); return }
    const ctl = animate(0, 1, { duration: DRAW, delay: 0.35, ease: [0.45, 0.05, 0.35, 1], onUpdate: setT, onComplete: () => drawn.current() })
    return () => ctl.stop()
  }, [])

  const n = points.length - 1
  const top = total / 3600
  const step = stepFor(top)
  const max = Math.max(top, 1) * 1.04
  const w = width - PAD.left - PAD.right
  const h = height - PAD.top - PAD.bottom
  const x = (i) => PAD.left + (w * i) / n
  const y = (s) => PAD.top + h * (1 - s / 3600 / max)
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.left)}`).join('')
  const area = `${line}L${x(n)},${y(0)}L${x(0)},${y(0)}Z`
  const ticks = []
  for (let v = 0; v <= max; v += step) ticks.push(v)
  // about four dates, always with the last day
  const every = Math.max(1, Math.ceil((n - 1) / 3))
  const labelled = points.map((_, i) => i).filter((i) => i >= 1 && (n - i) % every === 0)

  const at = t * n
  const i0 = Math.min(n - 1, Math.floor(at))
  const now = points[i0].left + (points[i0 + 1].left - points[i0].left) * (at - i0)
  const done = t >= 1
  const ok = finished(data)

  const point = (e) => {
    if (!done) return
    const r = e.currentTarget.getBoundingClientRect()
    setHover(Math.max(0, Math.min(n, Math.round(((e.clientX - r.left - PAD.left) / w) * n))))
  }
  const leave = () => { setHover(null); onHold(false) }

  return (
    <div className={'bd' + (width > 700 ? ' big' : '')} onPointerEnter={() => onHold(true)} onPointerLeave={leave}>
      <div className="bd-stats">
        <Stat label="Planned" value={hours(total)} />
        <Stat label="Logged" value={hours(data.logged * t)} />
        <Stat label="Tickets done" value={`${Math.round(data.done * t)} of ${data.tickets}`} />
        <Stat label="Hours left" value={hours(now)} main />
      </div>
      <div className="bd-plot" style={{ width }}>
        <svg width={width} height={height} role="img" onPointerMove={point} onPointerDown={point}
          aria-label={`Burndown of ${data.name}: ${hours(total)} planned, ${hours(data.left)} left at the end.`}>
          <defs>
            <clipPath id="bd-reveal"><rect x="0" y="0" width={PAD.left + w * t} height={height} /></clipPath>
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              <line className="bd-grid" x1={PAD.left} x2={PAD.left + w} y1={y(v * 3600)} y2={y(v * 3600)} />
              <text className="bd-tick" x={PAD.left - 8} y={y(v * 3600) + 4} textAnchor="end">{v}h</text>
            </g>
          ))}
          {labelled.map((i) => (
            <text key={i} className="bd-tick" x={x(i)} y={height - 6} textAnchor={i === n ? 'end' : 'middle'}>{day(points[i].date)}</text>
          ))}
          <line className="bd-ideal" x1={x(0)} y1={y(total)} x2={x(n)} y2={y(0)} />
          <g clipPath="url(#bd-reveal)">
            <path className="bd-area" d={area} />
            <path className="bd-line" d={line} />
          </g>
          {hover != null && <line className="bd-cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={y(0)} />}
          <circle className="bd-dot" r="5" cx={hover != null ? x(hover) : x(at)} cy={y(hover != null ? points[hover].left : now)} />
        </svg>
        {hover != null && (
          <div className="bd-tip" style={{ left: Math.max(74, Math.min(width - 74, x(hover))) }}>
            <strong>{hours(points[hover].left)} left</strong>
            <span>{hover === 0 ? 'Sprint start' : dayFull(points[hover].date)}</span>
            <span>Ideal {hours(total * (1 - hover / n))}</span>
          </div>
        )}
      </div>
      <div className="bd-foot">
        <span className="bd-key"><i className="solid" /> Hours left</span>
        <span className="bd-key"><i className="dashed" /> Ideal pace</span>
        <span className={'bd-result' + (done ? ' show' : '') + (ok ? ' ok' : '')} aria-hidden={!done}>
          <Icon name={ok ? 'check' : 'clock'} size={14} /> {ok ? 'Everything finished' : `${hours(data.left)} left over`}
        </span>
      </div>
      <table className="bd-table">
        <caption>Hours left per day</caption>
        <tbody>
          {points.map((p, i) => <tr key={i}><th scope="row">{i ? dayFull(p.date) : 'Sprint start'}</th><td>{hours(p.left)}</td></tr>)}
        </tbody>
      </table>
    </div>
  )
}

const Stat = ({ label, value, main }) => (
  <div className={'bd-stat' + (main ? ' bd-lead' : '')}><span>{label}</span><strong>{value}</strong></div>
)

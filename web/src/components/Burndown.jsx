import { animate } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { finished } from '../lib/burndown.js'
import { Icon } from './ui.jsx'

const DRAW = 4 // seconds to draw the sprint
const PAD = { top: 14, right: 14, bottom: 26, left: 44 }
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Round axis step that puts a few gridlines above zero. */
function stepFor(max) {
  const raw = max / 5
  const p = 10 ** Math.floor(Math.log10(raw))
  return Math.max(1, [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw))
}

/**
 * The finished sprint's burndown [view] (see lib/burndown.js), drawn along its line so a cliff
 * really falls, with the numbers counting along. Then come the jokes, and pointing at a day
 * shows it. onDrawn runs once the line reaches the end.
 */
export default function Burndown({ name, view, views, onView, onDrawn, onHold }) {
  const { line, days, total } = view
  const [t, setT] = useState(still() ? 1 : 0) // how much of the line is drawn, 0..1
  const [hover, setHover] = useState(null)
  // fills a big screen without pushing the button off a short one
  const [{ width, height, room }] = useState(() => {
    const iw = window.innerWidth, ih = window.innerHeight
    const room = ih < 700 || (iw < 700 && ih < 850) ? 1 : iw < 700 ? 2 : 3 // jokes that fit
    return {
      room,
      width: Math.min(860, iw - 48),
      height: Math.round(Math.max(170, Math.min(400, ih - 440 - room * (iw < 700 ? 74 : 52), iw * 0.64))),
    }
  })
  const drawn = useRef(onDrawn)
  drawn.current = onDrawn
  useEffect(() => {
    if (still()) { drawn.current(); return }
    const ctl = animate(0, 1, { duration: DRAW, delay: 0.35, ease: [0.45, 0.05, 0.35, 1], onUpdate: setT, onComplete: () => drawn.current() })
    return () => ctl.stop()
  }, [])

  const max = total * 1.06
  const step = stepFor(total)
  const w = width - PAD.left - PAD.right
  const h = height - PAD.top - PAD.bottom
  const x = (v) => PAD.left + w * v
  const y = (v) => PAD.top + h * (1 - v / max)
  const ticks = []
  for (let v = 0; v <= max; v += step) ticks.push(v)

  // the line in pixels, with the distance travelled at each corner
  const path = useMemo(() => {
    let len = 0
    return line.map((p, i) => {
      const q = { px: x(p.x), py: y(p.v), ...p }
      if (i) len += Math.hypot(q.px - x(line[i - 1].x), q.py - y(line[i - 1].v))
      return { ...q, len }
    })
  }, [line])
  const at = t * path[path.length - 1].len
  const i1 = Math.max(1, path.findIndex((p) => p.len >= at - 1e-6))
  const [a, b] = [path[i1 - 1], path[i1]]
  const f = b.len > a.len ? Math.min(1, (at - a.len) / (b.len - a.len)) : 1
  const now = { x: a.x + (b.x - a.x) * f, v: a.v + (b.v - a.v) * f }
  const upTo = [...path.slice(0, i1).map((p) => `${p.px},${p.py}`), `${x(now.x)},${y(now.v)}`]
  const done = t >= 1
  const ok = finished(view)
  const fmt = (v) => `${Math.round(v)}${view.unit}`
  const shown = hover != null ? days[hover] : now

  const point = (e) => {
    if (!done) return
    const at = (e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.left) / w
    setHover(days.reduce((best, d, i) => (Math.abs(d.x - at) < Math.abs(days[best].x - at) ? i : best), 0))
  }

  return (
    <div className={'bd' + (width > 700 ? ' big' : '')} onPointerEnter={() => onHold(true)} onPointerLeave={() => { setHover(null); onHold(false) }}>
      <div className="bd-stats">
        {view.stats(now.x).map(([label, value]) => <Stat key={label} label={label} value={value} />)}
        <Stat label={view.leftLabel} value={fmt(now.v)} main />
      </div>
      <div className="bd-plot" style={{ width }}>
        <svg width={width} height={height} role="img" onPointerMove={point} onPointerDown={point}
          aria-label={`${view.tab} burndown of ${name}: ${fmt(total)} at most, ${fmt(view.left)} left at the end.`}>
          {view.weekends.map(([from, to]) => (
            <rect key={from} className="bd-weekend" x={x(from)} y={PAD.top} width={x(to) - x(from)} height={h} />
          ))}
          {ticks.map((v) => (
            <g key={v}>
              <line className="bd-grid" x1={PAD.left} x2={PAD.left + w} y1={y(v)} y2={y(v)} />
              <text className="bd-tick" x={PAD.left - 8} y={y(v) + 4} textAnchor="end">{fmt(v)}</text>
            </g>
          ))}
          {view.ticks.map((k) => (
            <text key={k.x} className="bd-tick" x={x(k.x)} y={height - 6} textAnchor={k.x === 1 ? 'end' : 'middle'}>{k.label}</text>
          ))}
          <line className="bd-ideal" x1={x(0)} y1={y(total)} x2={x(1)} y2={y(0)} />
          <path className="bd-area" d={`M${x(0)},${y(0)}L${upTo.join('L')}L${x(now.x)},${y(0)}Z`} />
          <path className="bd-line" d={`M${upTo.join('L')}`} />
          {hover != null && <line className="bd-cross" x1={x(shown.x)} x2={x(shown.x)} y1={PAD.top} y2={y(0)} />}
          <circle className="bd-dot" r="5" cx={x(shown.x)} cy={y(shown.v)} />
        </svg>
        {hover != null && (
          <div className="bd-tip" style={{ left: Math.max(74, Math.min(width - 74, x(shown.x))) }}>
            <strong>{fmt(shown.v)} left</strong>
            <span>{shown.label}</span>
            <span>Ideal {fmt(total * (1 - shown.x))}</span>
          </div>
        )}
      </div>
      <div className="bd-foot">
        <span className="bd-key"><i className="solid" /> {view.leftLabel}</span>
        <span className="bd-key"><i className="dashed" /> Ideal pace</span>
        {view.weekends.length > 0 && <span className="bd-key"><i className="block" /> Weekend</span>}
        <span className={'bd-result' + (done ? ' show' : '') + (ok ? ' ok' : '')} aria-hidden={!done}>
          <Icon name={ok ? 'check' : 'clock'} size={14} /> {ok ? 'Everything finished' : `${fmt(view.left)}${view.unit ? '' : ' points'} left over`}
        </span>
      </div>
      <ul className={'bd-jokes' + (done ? ' show' : '')} aria-hidden={!done}>
        {view.jokes.slice(0, room).map((j, i) => (
          <li key={j.icon} style={{ transitionDelay: `${0.5 + i * 0.9}s` }}>
            <span className="bd-emoji" aria-hidden="true">{j.icon}</span>
            <span><strong>{j.joke}</strong><span>{j.tip}</span></span>
          </li>
        ))}
      </ul>
      {views.length > 1 && (
        <div className="bd-tabs" role="group" aria-label="Burndown by">
          {views.map((v) => (
            <button key={v.id} aria-pressed={v === view} onClick={(e) => { e.stopPropagation(); if (v !== view) onView(v.id) }}>{v.tab}</button>
          ))}
        </div>
      )}
      <table className="bd-table">
        <caption>{view.leftLabel} per day</caption>
        <tbody>
          {days.map((d, i) => <tr key={i}><th scope="row">{d.label}</th><td>{fmt(d.v)}</td></tr>)}
        </tbody>
      </table>
    </div>
  )
}

const Stat = ({ label, value, main }) => (
  <div className={'bd-stat' + (main ? ' bd-lead' : '')}><span>{label}</span><strong>{value}</strong></div>
)

import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

/**
 * What happens when everyone picks the same card. The room counts its agreements and everyone plays
 * the same one, so a team sees all of them before any comes back.
 * Avatars and cards do their own part in Table.jsx (the lap, the dance, the stack).
 */
export const PARTIES = ['burst', 'fireworks', 'stack', 'lap', 'rain', 'disco']
const COLORS = ['#ff6b35', '#7d9bff', '#3dd68c', '#ffd60a', '#f2708a', '#4dd0e1', '#f4efe6']

/** The part of a celebration that belongs to the table. */
export function TableParty({ name }) {
  if (useReducedMotion()) return null
  if (name === 'burst') return <Burst />
  if (name === 'stack') return <Slam />
  if (name === 'disco') return <Disco />
  return null
}

/** The part that fills the window. */
export function ScreenParty({ name, value }) {
  if (useReducedMotion()) return null
  if (name === 'fireworks') return createPortal(<Fireworks />, document.body)
  if (name === 'rain') return createPortal(<Rain value={value} />, document.body)
  return null
}

/** Tally strokes thrown out from the middle of the table. */
function Burst() {
  return (
    <div className="pk-burst" aria-hidden="true">
      {Array.from({ length: 25 }, (_, i) => {
        const a = (i / 25) * Math.PI * 2
        const far = 170 + ((i * 53) % 90)
        return (
          <motion.i key={i} className={i % 5 === 4 ? 'slash' : ''} initial={{ x: 0, y: 0, rotate: (a * 180) / Math.PI + 90, scaleY: 0.2, opacity: 0 }}
            animate={{ x: Math.cos(a) * far * 1.5, y: Math.sin(a) * far * 0.75, scaleY: [0.2, 1.3, 0.3], opacity: [0, 1, 0] }} transition={{ duration: 0.9, ease: 'easeOut' }} />
        )
      })}
    </div>
  )
}

/** Rings from the moment the stacked cards land. */
const Slam = () => (
  <div className="pk-burst" aria-hidden="true">
    {[0, 0.12, 0.24].map((d) => (
      <motion.b key={d} className="pk-ring" initial={{ scale: 0.2, opacity: 0 }} animate={{ scale: [0.2, 0.2, 5], opacity: [0, 0.9, 0] }} transition={{ duration: 0.8, delay: 1.5 + d, times: [0, 0.02, 1], ease: 'easeOut' }} />
    ))}
  </div>
)

/** A mirror ball comes down and throws coloured light on the table. */
function Disco() {
  const hold = { duration: 6, times: [0, 0.12, 0.88, 1], ease: 'easeInOut' }
  return (
    <>
      <motion.div className="pk-lights" aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={hold}>
        {COLORS.slice(0, 6).map((c, i) => <i key={c} style={{ '--c': c, animationDelay: `${-i * 0.9}s`, animationDuration: `${3.4 + (i % 3)}s` }} />)}
      </motion.div>
      <motion.div className="pk-ball" aria-hidden="true" initial={{ y: -330 }} animate={{ y: [-330, 0, 0, -330] }} transition={hold}>
        <span />
        <svg viewBox="0 0 80 80" width="76" height="76">
          <defs><clipPath id="pk-ball"><circle cx="40" cy="40" r="38" /></clipPath></defs>
          <g clipPath="url(#pk-ball)">
            <rect width="80" height="80" fill="#8a8f9f" />
            {Array.from({ length: 64 }, (_, i) => <rect key={i} className="pk-tile" x={(i % 8) * 10 + 0.8} y={Math.floor(i / 8) * 10 + 0.8} width="8.400" height="8.400" fill={i % 5 === 0 ? COLORS[i % 6] : '#e9ebf2'} style={{ animationDelay: `${-((i * 37) % 20) / 10}s` }} />)}
          </g>
        </svg>
      </motion.div>
    </>
  )
}

/** The agreed card, raining. */
const Rain = ({ value }) => (
  <div className="pk-rain" aria-hidden="true">
    {Array.from({ length: 44 }, (_, i) => {
      const near = (i * 7) % 3
      return (
        <i key={i} className={i % 6 === 5 ? 'back' : ''} style={{
          left: `${(i * 61) % 100}%`, '--s': 0.6 + near * 0.35, '--sway': `${((i * 29) % 120) - 60}px`, '--spin': `${((i * 97) % 900) - 450}deg`,
          animationDelay: `${((i * 43) % 220) / 100}s`, animationDuration: `${3.2 - near * 0.6}s`, zIndex: near,
        }}>{i % 6 === 5 ? '' : value}</i>
      )
    })}
  </div>
)

function Fireworks() {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = innerWidth * dpr
    canvas.height = innerHeight * dpr
    ctx.scale(dpr, dpr)
    ctx.lineCap = 'round'
    const shells = Array.from({ length: 9 }, (_, i) => ({
      at: i * 0.38, x: innerWidth * (0.18 + 0.64 * (((i * 5) % 9) / 8)), top: innerHeight * (0.14 + ((i * 3) % 5) * 0.07),
      color: COLORS[i % COLORS.length], shape: i % 3, sparks: null,
    }))
    const RISE = 0.7
    let raf, last
    const start = performance.now()
    const tick = (now) => {
      const t = (now - start) / 1000
      const dt = Math.min(0.04, (now - (last || now)) / 1000)
      last = now
      ctx.clearRect(0, 0, innerWidth, innerHeight)
      for (const s of shells) {
        const age = t - s.at
        if (age < 0) continue
        if (age < RISE) {
          const k = 1 - (1 - age / RISE) ** 2
          const y = innerHeight + (s.top - innerHeight) * k
          ctx.globalAlpha = 0.9
          ctx.strokeStyle = s.color
          ctx.lineWidth = 3
          ctx.beginPath(); ctx.moveTo(s.x, y + 34 * (1 - k) + 6); ctx.lineTo(s.x, y); ctx.stroke()
          continue
        }
        s.sparks ||= Array.from({ length: 64 }, (_, i) => {
          const a = (i / 64) * Math.PI * 2
          // round, double ring, or a five-pointed star
          const v = s.shape === 0 ? 120 + ((i * 47) % 180) : s.shape === 1 ? (i % 2 ? 290 : 160) : 170 + 130 * Math.abs(Math.cos(a * 2.5))
          return { x: s.x, y: s.top, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: i % 4 ? s.color : '#fff3d6' }
        })
        const fade = 1 - (age - RISE) / 1.5
        if (fade <= 0) continue
        for (const p of s.sparks) {
          p.vx *= 1 - 1.7 * dt
          p.vy = p.vy * (1 - 1.7 * dt) + 130 * dt
          p.x += p.vx * dt
          p.y += p.vy * dt
          ctx.globalAlpha = fade
          ctx.strokeStyle = p.c
          ctx.lineWidth = 3.2 * fade + 0.6
          ctx.beginPath(); ctx.moveTo(p.x - p.vx * 0.07, p.y - p.vy * 0.07); ctx.lineTo(p.x, p.y); ctx.stroke()
        }
      }
      if (t < 6) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return <canvas ref={ref} className="confetti" aria-hidden="true" />
}

import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DECKS, THROWS } from '../../../api/_lib/poker.js'
import { Icon, Popover } from '../ui.jsx'
import { TableParty } from './Party.jsx'
import { CardBack, Face, flipGap, flipTime } from './parts.jsx'

const LAP = 28

/** Back to its own place, when a celebration is cut short by the next round. */
const settle = (el) => animate(el, { x: 0, y: 0, rotate: 0, scale: 1 }, { duration: 0.25 })

/** Seats spread around the table, clockwise, with you at the bottom. */
function seatsAround(players, me, { w, h }) {
  const small = w < 620
  const start = Math.max(0, players.findIndex((p) => p.id === me))
  const order = [...players.slice(start), ...players.slice(0, start)]
  const cx = w / 2, cy = h / 2
  const rx = cx - (small ? 40 : 62), ry = cy - 46
  return new Map(order.map((p, i) => {
    const a = Math.PI / 2 + (i / order.length) * Math.PI * 2
    // slightly squared-off ellipse, so side seats don't bunch up
    const ring = (b) => [Math.sign(Math.cos(b)) * Math.abs(Math.cos(b)) ** 0.8, Math.sign(Math.sin(b)) * Math.abs(Math.sin(b)) ** 0.8]
    const [ux, uy] = ring(a)
    // once round the table and back to this seat, as offsets from it
    const lap = Array.from({ length: LAP + 1 }, (_, k) => {
      const [x, y] = ring(a + (k / LAP) * Math.PI * 2)
      return [rx * (x - ux), ry * (y - uy)]
    })
    return [p.id, {
      i, x: cx + rx * ux, y: cy + ry * uy, above: uy < -0.3, lap,
      card: { x: cx + (rx - (small ? 58 : 112)) * ux, y: cy + (ry - (small ? 66 : 84)) * uy, tilt: ((i * 37) % 11) - 5 },
    }]
  }))
}

export default function Table({ view, phase, summary, party, onThrow, onHit, children }) {
  const ref = useRef(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const seated = useMemo(() => view.players.filter((p) => !p.watching), [view.players])
  const seats = useMemo(() => seatsAround(seated, view.me, size), [seated, view.me, size])
  const [aim, setAim] = useState(null) // { player, rect }
  const closeAim = useCallback(() => setAim(null), [])

  // ---------- things in the air ----------
  const [flights, setFlights] = useState([])
  const [hits, setHits] = useState({})
  const seen = useRef(null)
  useEffect(() => {
    const first = !seen.current
    seen.current ||= new Set()
    const fresh = view.events.filter((e) => !seen.current.has(e.id))
    fresh.forEach((e) => seen.current.add(e.id))
    if (!first && fresh.length) setFlights((f) => [...f, ...fresh])
  }, [view.events])
  const land = (e) => {
    setFlights((f) => f.filter((x) => x.id !== e.id))
    if (!e.to) return
    setHits((h) => ({ ...h, [e.to]: { n: (h[e.to]?.n || 0) + 1, kind: e.kind } }))
    onHit()
  }

  const flagged = (g, id) => phase === 'revealed' && !!g?.ids.includes(id)
  // cards turn over from the lowest vote to the highest, so the surprise comes last
  const { cards } = DECKS[view.deck]
  const order = phase === 'revealed'
    ? seated.filter((p) => p.voted).sort((a, b) => cards.indexOf(a.value) - cards.indexOf(b.value)).map((p) => p.id) : []
  const gap = flipGap(order.length)
  const center = { x: size.w / 2, y: size.h / 2 }
  const ready = size.w > 0

  return (
    <div className="pk-stage" ref={ref}>
      <div className={'pk-table' + (phase === 'countdown' ? ' tense' : '')} />
      {party && <TableParty key={view.round} name={party} />}
      <div className="pk-center">{children}</div>

      {ready && (
        <AnimatePresence>
          {seated.filter((p) => p.voted).map((p) => {
            const s = seats.get(p.id)
            const up = phase === 'revealed' && p.value
            const delay = up ? 0.1 + order.indexOf(p.id) * gap : 0
            return (
              <motion.div key={`${view.round}-${p.id}`} className="pk-card"
                initial={p.id === view.me ? { x: s.x, y: size.h + 120, scale: 1.5, rotate: 0, opacity: 1 } : { x: s.x, y: s.y, scale: 0.4, rotate: -200, opacity: 0 }}
                animate={{ x: s.card.x, y: s.card.y, scale: 1, rotate: s.card.tilt, opacity: 1 }}
                exit={{ x: center.x, y: center.y, scale: 0.5, rotate: 200, opacity: 0, transition: { duration: 0.35, delay: s.i * 0.03, ease: [0.5, 0, 0.8, 0.4] } }}
                transition={{ type: 'spring', stiffness: 200, damping: 21 }}>
                <Act party={party} i={order.indexOf(p.id)} n={order.length} dx={center.x - s.card.x} dy={center.y - s.card.y} tilt={s.card.tilt}>
                <motion.div className="pk-flip" initial={{ rotateY: up ? 180 : 0 }}
                  animate={phase === 'countdown' ? { rotateY: 0, x: [0, -1.5, 1.5, 0], y: -4 } : up ? { rotateY: 180, x: 0, y: [-4, -38, 0], scale: [1, 1.35, 1] } : { rotateY: 0, x: 0, y: 0, scale: 1 }}
                  transition={phase === 'countdown' ? { x: { repeat: Infinity, duration: 0.16 } }
                    : { rotateY: { type: 'spring', stiffness: 150, damping: 14, delay }, default: { duration: 0.5, delay, ease: ['easeOut', 'easeIn'] } }}>
                  <CardBack />
                  <div className="pk-face">{up ? p.value : ''}</div>
                </motion.div>
                </Act>
              </motion.div>
            )
          })}
        </AnimatePresence>
      )}

      {ready && (
        <AnimatePresence>
          {seated.map((p) => (
            <Seat key={p.id} p={p} seat={seats.get(p.id)} me={p.id === view.me} host={p.id === view.host} hit={hits[p.id]} revealed={phase === 'revealed'} thinking={phase === 'voting' && !p.voted && p.online}
              nudge={view.nudge?.to.includes(p.id) && !p.voted ? view.nudge.id : null} party={party}
              note={flagged(summary?.low, p.id) ? 'Lowest' : flagged(summary?.high, p.id) ? 'Highest' : null} delay={flipTime(order.length)}
              onAim={(rect) => setAim({ player: p, rect })} />
          ))}
        </AnimatePresence>
      )}

      {ready && flights.map((e) => <Flight key={e.id} e={e} from={seats.get(e.from) || center} to={seats.get(e.to)} onDone={() => land(e)} />)}

      <AnimatePresence>
        {aim && (
          <Popover anchor={aim.rect} onClose={closeAim} width={284} className="pk-aim">
            <div className="pk-aim-title">Throw something at {aim.player.name}</div>
            <div className="pk-aim-row">
              {THROWS.map((k) => <button key={k} aria-label={`Throw ${k}`} onClick={() => onThrow(k, aim.player.id)}>{k}</button>)}
            </div>
          </Popover>
        )}
      </AnimatePresence>
    </div>
  )
}

/** A card's part in the celebration: with 'stack', all cards pile up in the middle, slam down and fly home. */
function Act({ party, i, n, dx, dy, tilt, children }) {
  const ref = useRef(null)
  const still = useReducedMotion()
  useEffect(() => {
    const el = ref.current
    if (still || !party || !el) return
    const c = party === 'stack'
      ? animate(el, {
          x: [0, dx, dx, dx, dx, 0], y: [0, dy - 14, dy - 60, dy, dy, 0],
          rotate: [0, 360 - tilt, 360 - tilt, 360 - tilt + (i - (n - 1) / 2) * 13, 360 - tilt + (i - (n - 1) / 2) * 13, 720], scale: [1, 1.5, 2.1, 1.7, 1.7, 1],
        }, { duration: 3.4, delay: i * 0.05, times: [0, 0.24, 0.38, 0.44, 0.72, 1], ease: ['easeInOut', 'easeOut', 'easeIn', 'linear', 'easeInOut'] })
      : party === 'disco'
        ? animate(el, { y: [0, -8, 0], rotate: [0, i % 2 ? 9 : -9, 0] }, { duration: 0.45, delay: 0.5, repeat: 10 })
        : party === 'lap'
          ? animate(el, { rotate: [0, 360], scale: [1, 1.15, 1] }, { duration: 0.8, delay: i * 0.12, repeat: 2, repeatDelay: 0.3 })
          : null
    return () => { c?.stop(); settle(el) }
  }, [party, still])
  return <div className="pk-act" ref={ref}>{children}</div>
}

function Seat({ p, seat, me, host, hit, note, delay, revealed, thinking, nudge, party, onAim }) {
  const body = useRef(null)
  const still = useReducedMotion()
  useEffect(() => {
    if (!hit || still || !body.current) return
    const c = hit.kind === '❤️'
      ? animate(body.current, { scale: [1, 1.3, 0.95, 1.2, 1] }, { duration: 0.8 })
      : animate(body.current, { x: [0, -9, 7, -4, 0], rotate: [0, -12, 9, -4, 0] }, { duration: 0.45 })
    return () => c.stop()
  }, [hit, still])
  // being reminded: a jump in the seat
  useEffect(() => {
    if (still || !body.current || !nudge) return
    const c = animate(body.current, { y: [0, -16, 0, -9, 0], rotate: [0, -10, 10, -6, 0] }, { duration: 0.8 })
    const el = body.current
    return () => { c.stop(); settle(el) }
  }, [nudge, still])
  // everyone agreed: run a lap, dance, or do the wave
  useEffect(() => {
    if (still || !body.current || !party) return
    const el = body.current
    const c = party === 'lap'
      ? animate(el, { x: seat.lap.map((q) => q[0]), y: seat.lap.map((q, k) => q[1] - (k % 2 && k < LAP ? 13 : 0)), rotate: seat.lap.map((_, k) => (k === 0 || k === LAP ? 0 : k % 2 ? 9 : -9)) }, { duration: 3.6, ease: 'linear' })
      : party === 'disco'
        ? animate(el, { x: [0, -11, 0, 11, 0], y: [0, -9, 0, -9, 0], rotate: [0, -16, 0, 16, 0] }, { duration: 0.9, repeat: 5, delay: 0.5, ease: 'easeInOut' })
        : animate(el, { y: [0, -30, 0] }, { duration: 0.5, delay: (party === 'stack' ? 1.55 : 0) + seat.i * 0.07, repeat: 2, repeatDelay: 0.35, ease: ['easeOut', 'easeIn'] })
    return () => { c.stop(); settle(el) }
  }, [party, still])
  return (
    <motion.div className={'pk-seat' + (seat.above ? ' above' : '') + (p.online ? '' : ' away')}
      initial={{ x: seat.x, y: seat.y, scale: 0, opacity: 0 }} animate={{ x: seat.x, y: seat.y, scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 260, damping: 22 }}>
      <button ref={body} className="pk-seat-btn" disabled={me} onClick={(e) => onAim(e.currentTarget.getBoundingClientRect())}
        aria-label={`${p.name}${p.voted ? ', voted' : ''}${me ? '' : '. Throw something'}`}>
        <Face player={p} />
        <AnimatePresence>
          {p.voted && !revealed && (
            <motion.span className="pk-ok" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}>
              <Icon name="check" size={12} />
            </motion.span>
          )}
          {thinking && (
            <motion.span key="think" className={'pk-think' + (nudge ? ' rung' : '')} initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}>
              {nudge ? <Icon name="bell" size={13} /> : <><i /><i /><i /></>}
            </motion.span>
          )}
        </AnimatePresence>
        {hit?.kind === '🍅' && !still && <Stain key={hit.n} />}
      </button>
      <span className="pk-name">{me ? 'You' : p.name}{host && <span className="pk-host"> (host)</span>}{!p.online && ' (away)'}</span>
      <AnimatePresence>
        {note && (
          <motion.span className={'pk-note ' + note.toLowerCase()} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 18, delay }}>{note}</motion.span>
        )}
      </AnimatePresence>
      {hit && !still && <Splat key={hit.n} kind={hit.kind} />}
    </motion.div>
  )
}

/** What a tomato leaves behind for a few seconds. */
const Stain = () => (
  <motion.svg className="pk-stain" viewBox="0 0 48 48" aria-hidden="true" initial={{ scale: 0.2, opacity: 1 }} animate={{ scale: [0.2, 1.1, 1, 1], y: [0, 0, 1, 7], opacity: [1, 1, 1, 0] }}
    transition={{ duration: 4, times: [0, 0.04, 0.1, 1] }}>
    <path d="M24 7c5-1 7 4 11 5s7 5 5 10c-1 4 3 8-1 12s-6 1-8 5-3 9-6 8-2-6-6-7-8 1-10-4 0-7-3-11 0-9 4-10 6-7 14-8z" />
    <circle cx="6" cy="38" r="3" /><circle cx="42" cy="8" r="2.500" />
  </motion.svg>
)

function Splat({ kind }) {
  return (
    <span className="pk-splat" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => {
        const a = (i / 7) * Math.PI * 2
        return (
          <motion.i key={i} initial={{ x: 0, y: 0, scale: 0.9, opacity: 1 }}
            animate={{ x: Math.cos(a) * 46, y: Math.sin(a) * 46 + 14, scale: 0.3, opacity: 0, rotate: 180 }} transition={{ duration: 0.6, ease: 'easeOut' }}>{kind}</motion.i>
        )
      })}
    </span>
  )
}

/** A throw arcs across the table; a reaction drifts up from whoever sent it. */
function Flight({ e, from, to, onDone }) {
  const spin = to && to.x < from.x ? -540 : 540
  const rocket = to && e.kind === '🚀'
  // the emoji already points up and to the right
  const nose = to ? (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI + 45 : 0
  // positions are fixed at launch: a resize or a new seat must not restart the flight
  const [path] = useState(() => (rocket
    ? { x: [from.x, from.x - (to.x - from.x) * 0.08, to.x], y: [from.y, from.y - (to.y - from.y) * 0.08, to.y], rotate: nose, scale: [0.5, 1.2, 1.7], opacity: [1, 1, 1] }
    : to ? { x: [from.x, (from.x + to.x) / 2, to.x], y: [from.y, Math.min(from.y, to.y) - 90, to.y], rotate: [0, spin / 2, spin], scale: [0.6, 1.5, 1], opacity: [1, 1, 1] }
    : { x: [from.x, from.x + 16, from.x - 12, from.x + 8], y: [from.y - 30, from.y - 70, from.y - 110, from.y - 150], scale: [0.4, 1.3, 1.2, 1], opacity: [0, 1, 1, 0] }))
  // two fading copies follow a throw, like a smear frame
  const copies = to ? [0.35, 0.18] : []
  const timing = (delay) => (rocket ? { duration: 0.7, delay, times: [0, 0.35, 1], ease: ['easeOut', 'easeIn'], rotate: { duration: 0 } }
    : to ? { duration: 0.75, delay, x: { ease: 'linear', duration: 0.75, delay }, y: { ease: ['easeOut', 'easeIn'], duration: 0.75, delay } } : { duration: 1.7 })
  return (
    <>
      {copies.map((o, i) => (
        <motion.span key={o} className="pk-flight" aria-hidden="true" initial={{ x: from.x, y: from.y, opacity: 0 }} animate={{ ...path, opacity: [o, o, 0] }} transition={timing(0.045 * (i + 1))}>{e.kind}</motion.span>
      ))}
      <motion.span className="pk-flight" aria-hidden="true" initial={{ x: from.x, y: from.y, opacity: 0 }} animate={path} onAnimationComplete={onDone} transition={timing(0)}>{e.kind}</motion.span>
    </>
  )
}

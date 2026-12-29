import { motion } from 'motion/react'

const COLORS = ['#ff8a5c', '#8fa8ff', '#4ddb98', '#ffd84a', '#f58ba1', '#5fd6e4', '#c9a6ff', '#e8dcc4']
export const colorOf = (p) => COLORS[p.color % COLORS.length]

export const Face = ({ player, size = 48 }) => (
  <span className="pk-avatar" style={{ background: colorOf(player), width: size, height: size, fontSize: size * 0.42 }}>
    {[...player.name][0].toUpperCase()}
  </span>
)

const STROKES = ['M7 6 L6 34', 'M15 4.500 L14.600 35', 'M23 6 L23.400 34', 'M31 5 L30.600 35']
const SLASH = 'M1 27 C12 22 23 16 37 9'

/** Stint's logo as a counting system: four strokes, and the fifth is the orange slash. */
export function TallyMarks({ count, of = count, height = 36, delay = 0 }) {
  const groups = Math.ceil(Math.max(count, of) / 5)
  return (
    <span className="pk-tally" role="img" aria-label={of > count ? `${count} of ${of}` : String(count)}>
      {Array.from({ length: groups }, (_, g) => (
        <svg key={g} viewBox="0 0 38 40" height={height} width={(height * 38) / 40} aria-hidden="true">
          {[...STROKES, SLASH].map((d, i) => {
            const n = g * 5 + i
            const cls = i === 4 ? 'slash' : ''
            return (
              <g key={d}>
                {n < of && <path d={d} className={'ghost ' + cls} />}
                {n < count && (
                  <motion.path d={d} className={'ink ' + cls} initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: 0.28, delay: delay + (delay ? n * 0.09 : 0), ease: [0.3, 0.8, 0.4, 1], opacity: { duration: 0.01, delay: delay + (delay ? n * 0.09 : 0) } }} />
                )}
              </g>
            )
          })}
        </svg>
      ))}
    </span>
  )
}

/** How long [n] cards take to turn over one after another, in seconds. */
export const flipGap = (n) => Math.min(0.2, 1.8 / Math.max(1, n))
export const flipTime = (n) => 0.45 + flipGap(n) * n

/** Stint's credit, with the tally that draws itself when it appears. */
export const PoweredBy = () => (
  <a className="pk-powered" href="/" target="_blank" rel="noreferrer">
    Powered by <TallyMarks count={5} height={13} delay={0.5} /> <b>Stint</b>
  </a>
)

export const CardBack = () => (
  <div className="pk-back">
    <svg viewBox="0 0 38 40" aria-hidden="true">
      {STROKES.map((d) => <path key={d} d={d} />)}
      <path d={SLASH} className="slash" />
    </svg>
  </div>
)

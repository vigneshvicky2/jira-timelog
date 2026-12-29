import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { DECKS } from '../../../api/_lib/poker.js'
import { usePoker } from '../../lib/pokerStore.js'
import { navigate } from '../../lib/route.js'
import { useStore } from '../../store.js'
import { Icon, Spinner } from '../ui.jsx'
import Room from './Room.jsx'
import { CardBack, PoweredBy } from './parts.jsx'
import './poker.css'

/** /poker opens a new room; /poker/<code> joins one. Works without a Jira connection. */
export default function Poker({ code }) {
  const status = usePoker((s) => s.status)
  const live = usePoker((s) => s.status === 'live' && s.view?.code === code)
  useEffect(() => {
    if (code) usePoker.getState().enter(code)
    else usePoker.getState().pause()
  }, [code])
  useEffect(() => () => usePoker.getState().pause(), [])

  let page
  if (!code) page = <Entry key="new" />
  else if (live) page = <Room key="room" />
  else if (status === 'closed') page = <Closed key="closed" />
  else if (status === 'join') page = <Entry key="join" code={code} />
  else page = <div key="wait" className="pk-wait"><Spinner size={26} /></div>

  return (
    <motion.div className="poker" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
      <AnimatePresence mode="wait">{page}</AnimatePresence>
    </motion.div>
  )
}

const HomeLink = () => {
  const connected = useStore((s) => !!s.config)
  return (
    <button className="ghost-btn pk-home" onClick={() => navigate('/')}>
      <Icon name="left" size={16} /> {connected ? 'Timesheet' : 'Stint'}
    </button>
  )
}

/** The name form, for opening a room or joining one. */
function Entry({ code }) {
  const me = useStore((s) => s.me)
  const saved = usePoker((s) => s.name)
  const [name, setName] = useState(null)
  const [deck, setDeck] = useState('fib')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const value = name ?? (saved || (me?.displayName || '').split(' ')[0])

  const go = async (watching = false) => {
    if (busy) return
    if (!value.trim()) return setError('Enter your name so the others know who voted.')
    setBusy(true)
    setError(null)
    try {
      const s = usePoker.getState()
      if (code) await s.joinRoom(code, value.trim(), watching)
      else navigate('/poker/' + (await s.createRoom(value.trim(), deck)))
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <motion.div className="pk-entry" exit={{ opacity: 0, transition: { duration: 0.15 } }}>
      <HomeLink />
      <Fan deck={deck} />
      <form className="pk-form" onSubmit={(e) => { e.preventDefault(); go() }}>
        <h1>{code ? 'Your team is at the table' : 'Estimate your sprint together'}</h1>
        <p className="muted">
          {code
            ? 'Enter your name to take a seat. You don’t need a Stint or Jira account.'
            : 'Everyone picks a card in secret, then all the cards turn over at once. Share the room link to invite people.'}
        </p>
        <label className="field">
          <span>Your name</span>
          <input value={value} maxLength={32} onChange={(e) => setName(e.target.value)} autoComplete="given-name" autoFocus />
        </label>
        {!code && (
          <fieldset className="pk-decks">
            <legend>Cards</legend>
            {Object.entries(DECKS).map(([id, d]) => (
              <button type="button" key={id} className={'chip' + (deck === id ? ' on' : '')} aria-pressed={deck === id} onClick={() => setDeck(id)}>{d.name}</button>
            ))}
          </fieldset>
        )}
        {error && <div className="error-text" role="alert">{error}</div>}
        <motion.button className="btn primary big" disabled={busy} whileTap={{ scale: 0.98 }}>
          {busy ? <Spinner size={18} /> : code ? 'Join the room' : 'Open a room'}
        </motion.button>
        {code && <button type="button" className="ghost-btn pk-watch" disabled={busy} onClick={() => go(true)}><Icon name="eye" size={16} /> Just watch</button>}
      </form>
      <PoweredBy />
    </motion.div>
  )
}

/** The chosen deck, dealt into a fan. Hover or tap a card to turn it over. */
function Fan({ deck }) {
  const cards = DECKS[deck].cards.filter((c) => c !== '?' && c !== '☕').slice(-7)
  const [turned, setTurned] = useState(null)
  const mid = (cards.length - 1) / 2
  return (
    <div className="pk-fan" aria-hidden="true">
      <AnimatePresence mode="popLayout">
        {cards.map((c, i) => (
          <motion.div key={deck + c} className="pk-fan-card" style={{ zIndex: i }}
            initial={{ x: 0, y: 160, rotate: 0, opacity: 0 }}
            animate={{ x: (i - mid) * 46, y: Math.abs(i - mid) ** 2 * 5 - (turned === i ? 26 : 0), rotate: (i - mid) * 8, opacity: 1 }}
            exit={{ y: 120, opacity: 0, transition: { duration: 0.18 } }}
            transition={{ type: 'spring', stiffness: 210, damping: 20, delay: turned == null ? i * 0.045 : 0 }}
            onPointerEnter={() => setTurned(i)} onPointerLeave={() => setTurned(null)}>
            <motion.div className="pk-flip" animate={{ rotateY: turned === i || (turned == null && i === cards.length - 1) ? 180 : 0 }}
              transition={{ type: 'spring', stiffness: 200, damping: 20, delay: turned == null ? 0.5 : 0 }}>
              <CardBack />
              <div className="pk-face">{c}</div>
            </motion.div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

function Closed() {
  const error = usePoker((s) => s.error)
  return (
    <div className="pk-entry">
      <HomeLink />
      <div className="pk-form">
        <h1>This room is closed</h1>
        <p className="muted">{error || 'Rooms close a day after they were last used.'}</p>
        <button className="btn primary big" onClick={() => navigate('/poker')}>Open a new room</button>
      </div>
    </div>
  )
}

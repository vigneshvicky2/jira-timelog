import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DECKS, NUDGE_GAP, REACTIONS, numeric, summarize } from '../../../api/_lib/poker.js'
import { usePoker } from '../../lib/pokerStore.js'
import { navigate } from '../../lib/route.js'
import { sounds } from '../../lib/sound.js'
import { LS, useStore } from '../../store.js'
import IssuePeek from '../IssuePeek.jsx'
import { Icon, KeyChip, Spinner } from '../ui.jsx'
import Queue, { nextTicket } from './Queue.jsx'
import { PARTIES, ScreenParty } from './Party.jsx'
import Table from './Table.jsx'
import { PoweredBy, TallyMarks, flipTime } from './parts.jsx'

const toast = (...a) => useStore.getState().toast(...a)
/** Runs a room action; a failure becomes a toast. Resolves to whether it worked. */
const act = (action, payload) => usePoker.getState().act(action, payload).then(() => true, (e) => (toast(e.message, 'error'), false))
const names = (list) => (list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)

const REMIND_AFTER = 30_000

export default function Room() {
  // leaving clears the view while this page is still fading out, so hold on to the last one
  const current = usePoker((s) => s.view)
  const last = useRef(current)
  if (current) last.current = current
  const view = last.current
  const offline = usePoker((s) => s.offline)
  const connected = useStore((s) => !!s.config)
  const peek = useStore((s) => s.peek)
  const [queueOpen, setQueueOpen] = useState(false)
  const [sound, setSound] = useState(() => LS.get('tl.pokerSound', false))
  const play = (name) => LS.get('tl.pokerSound', false) && sounds[name]()

  const me = view.players.find((p) => p.id === view.me)
  const isHost = view.host === view.me
  const host = view.players.find((p) => p.id === view.host)
  const phase = view.revealed ? 'revealed' : view.revealAt ? 'countdown' : 'voting'
  const ticket = view.queue.find((t) => t.id === view.current) || null
  const voters = view.players.filter((p) => !p.watching && (p.online || p.voted))
  const waiting = voters.filter((p) => !p.voted)
  const voted = voters.length - waiting.length
  const summary = useMemo(() => (view.revealed ? summarize(view.players, view.deck) : null), [view.revealed, view.players, view.deck])

  // 30 seconds after the first vote the host's page reminds whoever is left, once a round
  const remind = isHost && view.remind !== false && phase === 'voting' && voted > 0 && waiting.length > 0 && !view.nudge
  useEffect(() => {
    if (!remind) return
    const t = setTimeout(() => usePoker.getState().act('nudge', { auto: true }).catch(() => {}), REMIND_AFTER)
    return () => clearTimeout(t)
  }, [remind, view.round])

  // being reminded yourself: a bell, the tab's title and, if you allowed it, a notification
  const picked = usePoker((s) => s.picked)
  const [notify, setNotify] = useState(() => LS.get('tl.pokerNotify', false) && globalThis.Notification?.permission === 'granted')
  const nudged = phase === 'voting' && view.nudge?.to.includes(view.me) && !me.voted && !picked ? view.nudge : null
  const nudger = nudged && !nudged.auto ? view.players.find((p) => p.id === nudged.by)?.name : null
  const nudgeText = nudged && (nudger ? `${nudger} is waiting for your vote` : 'The team is waiting for your vote')
  useEffect(() => {
    if (!nudged) return
    const title = document.title
    document.title = 'Your vote is needed'
    if (view.now - nudged.t < 60_000) {
      play('nudge')
      if (notify && document.hidden) {
        try {
          const n = new Notification(nudgeText, { body: ticket?.summary || ticket?.key || 'Sprint poker', icon: '/favicon.svg', tag: 'stint-poker' })
          n.onclick = () => { window.focus(); n.close() }
        } catch {
          /* some phones only allow notifications from a service worker */
        }
      }
    }
    return () => { document.title = title }
  }, [nudged?.id])
  const toggleNotify = async () => {
    if (notify) {
      LS.set('tl.pokerNotify', false)
      return setNotify(false)
    }
    const ok = 'Notification' in window && (await Notification.requestPermission()) === 'granted'
    LS.set('tl.pokerNotify', ok)
    setNotify(ok)
    toast(ok ? 'You’ll get a notification when your vote is needed and this tab is in the background' : 'Notifications are blocked. Allow them for this site in your browser.', ok ? 'success' : 'error')
  }

  // celebrate only a reveal we watched happen, not one found on opening the page
  const watched = useRef(null)
  const [party, setParty] = useState(null)
  useEffect(() => {
    if (phase !== 'revealed') {
      watched.current = view.round
      return
    }
    if (watched.current !== view.round) return
    watched.current = null
    play('reveal')
    if (!summary?.consensus) return
    const t = setTimeout(() => {
      const name = PARTIES[(view.party ?? view.round) % PARTIES.length]
      setParty(name)
      if (name === 'burst') useStore.setState((s) => ({ celebrate: s.celebrate + 1 }))
      play('agree')
    }, flipTime(voters.length) * 1000)
    return () => {
      clearTimeout(t)
      setParty(null)
    }
  }, [phase, view.round])
  useEffect(() => {
    if (voted && phase === 'voting') play('card')
  }, [voted])

  const invite = async () => {
    const link = `${location.origin}/poker/${view.code}`
    try {
      await navigator.clipboard.writeText(link)
      toast('Invite link copied', 'success')
    } catch {
      toast(link, 'info', { duration: 12000 })
    }
  }
  const leave = async () => {
    await usePoker.getState().leave()
    navigate(connected ? '/' : '/poker')
  }

  return (
    <motion.div className="pk-room" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <header className="pk-top">
        {connected && <button className="icon-btn" onClick={() => navigate('/')} title="Timesheet" aria-label="Back to the timesheet"><Icon name="left" /></button>}
        <img src="/favicon.svg" alt="" className="pk-logo" />
        <div className="pk-brand"><h1>Sprint poker</h1><PoweredBy /></div>
        {offline && <span className="pk-offline" role="status"><Spinner size={13} /> Reconnecting</span>}
        <div className="pk-top-actions">
          <button className="icon-btn pk-queue-toggle" onClick={() => setQueueOpen(true)} aria-label="Tickets" title="Tickets"><Icon name="panel" /></button>
          <button className={'icon-btn' + (notify ? ' pk-on' : '')} aria-pressed={notify} onClick={toggleNotify} aria-label="Vote reminders as notifications" title={notify ? 'Turn vote notifications off' : 'Notify me when my vote is needed'}><Icon name="bell" /></button>
          <button className="icon-btn" aria-pressed={sound} title={sound ? 'Turn sounds off' : 'Turn sounds on'} aria-label="Sounds"
            onClick={() => { LS.set('tl.pokerSound', !sound); setSound(!sound); if (!sound) sounds.card() }}><Icon name={sound ? 'sound' : 'mute'} /></button>
          <button className="icon-btn" onClick={leave} title="Leave the room" aria-label="Leave the room"><Icon name="logout" /></button>
          <button className="btn primary small" onClick={invite}><Icon name="link" size={15} /> <span>Copy invite link</span></button>
        </div>
      </header>

      <Queue view={view} isHost={isHost} act={act} open={queueOpen} onClose={() => setQueueOpen(false)} />

      <main className="pk-main">
        <div className="pk-ticket">
          <AnimatePresence mode="wait">
            <motion.div key={ticket?.id || 'none'} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.2 }}>
              {ticket?.key && (connected
                ? <button onClick={() => useStore.getState().openPeek(ticket)} title="Open ticket details"><KeyChip k={ticket.key} /></button>
                : <KeyChip k={ticket.key} />)}
              <h2>{ticket ? ticket.summary || ticket.key : 'No ticket on the table'}</h2>
              {!ticket && <p className="muted">{isHost ? 'Add tickets from Jira or type your own. You can also vote without one.' : 'The host is choosing what to estimate.'}</p>}
            </motion.div>
          </AnimatePresence>
        </div>

        <Table view={view} phase={phase} summary={summary} party={party} onThrow={(kind, to) => act('fling', { kind, to })} onHit={() => play('hit')}>
          <Center {...{ view, phase, summary, voters, waiting, voted, isHost, host }} onTick={() => play('tick')} />
        </Table>

        <Dock {...{ view, phase, summary, me, isHost, ticket, connected, nudged, nudgeText }} />
      </main>
      {party && <ScreenParty key={view.round} name={party} value={summary?.suggestion} />}
      <AnimatePresence>{peek && <IssuePeek key={peek.key} issue={peek} />}</AnimatePresence>
    </motion.div>
  )
}

/** The middle of the table: votes coming in, the countdown, then the number. */
function Center({ view, phase, summary, voters, waiting, voted, isHost, host, onTick }) {
  const n = useCountdown(view, phase, onTick)
  const pop = { type: 'spring', stiffness: 320, damping: 17 }
  const mine = voters.some((p) => p.id === view.me && p.voted)
  const left = waiting.filter((p) => p.id !== view.me)
  const recent = useRecent(view.nudge, view.skew)
  return (
    <AnimatePresence mode="wait">
      {phase === 'voting' && (
        <motion.div key={'v' + view.round} className="pk-c" exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.12 } }} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <TallyMarks count={voted} of={voters.length} height={42} />
          <p aria-live="polite">
            {!voted ? 'Pick your card' : waiting.length ? (waiting.length > 3 ? `Waiting for ${waiting.length} people` : `Waiting for ${names(waiting.map((p) => (p.id === view.me ? 'you' : p.name)))}`) : 'Everyone has voted'}
          </p>
          <div className="pk-c-actions">
            {voted > 0 && (isHost || !waiting.length) && <motion.button className={'btn small pk-reveal' + (waiting.length ? '' : ' ready')} whileTap={{ scale: 0.95 }} onClick={() => act('reveal')}>Reveal cards</motion.button>}
            {voted > 0 && left.length > 0 && (isHost || mine) && (
              <motion.button className="btn small pk-remind" disabled={recent} whileTap={{ scale: 0.95 }} onClick={() => act('nudge')} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                <Icon name={recent ? 'check' : 'bell'} size={15} /> {recent ? 'Reminded' : left.length === 1 ? `Remind ${left[0].name}` : `Remind ${left.length} people`}
              </motion.button>
            )}
          </div>
          {!isHost && !host?.online && <button className="btn small pk-reveal" onClick={() => act('claim')}>Host is away. Take over</button>}
        </motion.div>
      )}
      {phase === 'countdown' && (
        <motion.div key={'c' + n} className="pk-c pk-count" initial={{ scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.5, opacity: 0, transition: { duration: 0.1 } }} transition={pop}>
          <motion.span className="pk-wave" initial={{ scale: 0.4, opacity: 0.9 }} animate={{ scale: 3.4, opacity: 0 }} transition={{ duration: 0.8, ease: 'easeOut' }} />
          {n}
        </motion.div>
      )}
      {phase === 'revealed' && (
        <motion.div key="r" className="pk-c" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }} transition={{ ...pop, delay: flipTime(voters.length) }}>
          {summary ? (
            <>
              <motion.strong key={byAverage(view, summary) ? 'average' : 'most'} className={'pk-big' + (summary.consensus ? ' agreed' : '')} initial={{ rotateX: 90 }} animate={{ rotateX: 0 }} transition={pop}>
                {byAverage(view, summary) ? +summary.average.toFixed(1) : summary.suggestion}
              </motion.strong>
              <p>{summary.consensus ? 'Everyone agrees'
                : byAverage(view, summary) ? `Average of ${summary.count} votes`
                  : summary.most.length > 1 ? `Tie between ${names(summary.most)}`
                    : `Most voted, ${summary.votes} of ${summary.count}`}</p>
            </>
          ) : <p>No estimates this round</p>}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** The room shows the most voted card unless the host switched to the average. */
const byAverage = (view, summary) => view.show === 'average' && !summary.consensus && summary.average != null

/** True until the last reminder is old enough to send another. */
function useRecent(nudge, skew) {
  const left = nudge ? nudge.t + NUDGE_GAP - (Date.now() + skew) : 0
  const [, again] = useState(0)
  useEffect(() => {
    if (left <= 0) return
    const t = setTimeout(() => again((n) => n + 1), left + 50)
    return () => clearTimeout(t)
  }, [nudge?.id])
  return left > 0
}

function useCountdown(view, phase, onTick) {
  const left = () => Math.max(1, Math.min(3, Math.ceil((view.revealAt - (Date.now() + view.skew)) / 800)))
  const [n, setN] = useState(3)
  useEffect(() => {
    if (phase !== 'countdown') return
    setN(left())
    const t = setInterval(() => setN(left()), 80)
    return () => clearInterval(t)
  }, [phase, view.revealAt])
  useEffect(() => {
    if (phase === 'countdown') onTick()
  }, [phase, n])
  return n
}

function Dock({ view, phase, summary, me, isHost, ticket, connected, nudged, nudgeText }) {
  const showHand = phase !== 'revealed' && !me.watching
  return (
    <section className="pk-dock">
      <AnimatePresence>
        {nudged && (
          <motion.div key={nudged.id} className="pk-nudge" role="alert" initial={{ y: 30, scale: 0.7, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 16 }}>
            <motion.span animate={{ rotate: [0, -24, 20, -14, 9, 0] }} transition={{ duration: 0.8, repeat: 2, repeatDelay: 0.8 }}><Icon name="bell" size={18} /></motion.span>
            {nudgeText}
          </motion.div>
        )}
      </AnimatePresence>
      <div className="pk-react" role="group" aria-label="React">
        {REACTIONS.map((k) => <motion.button key={k} whileTap={{ scale: 1.5 }} onClick={() => act('fling', { kind: k })} aria-label={`React ${k}`}>{k}</motion.button>)}
        <button className="ghost-btn tiny pk-seat-toggle" onClick={() => act('profile', { watching: !me.watching })}>
          <Icon name={me.watching ? 'person' : 'eye'} size={14} /> {me.watching ? 'Take a seat' : 'Just watch'}
        </button>
      </div>
      <AnimatePresence mode="wait">
        {showHand ? <Hand key="hand" view={view} me={me} locked={phase === 'countdown'} nudge={nudged?.id} />
          : phase === 'revealed' ? <Results key="results" {...{ view, summary, isHost, ticket, connected }} />
          : <motion.p key="watch" className="pk-watching muted" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>You’re watching. Votes appear here when the cards are turned over.</motion.p>}
      </AnimatePresence>
    </section>
  )
}

const SPOKEN = { '?': 'Not sure', '☕': 'I need a break' }

function Hand({ view, me, locked, nudge }) {
  const picked = usePoker((s) => s.picked)
  const mine = picked !== undefined ? picked : me.value
  const { cards } = DECKS[view.deck]
  const mid = (cards.length - 1) / 2
  const choose = (c) => usePoker.getState().vote(mine === c ? null : c).catch((e) => toast(e.message, 'error'))
  return (
    <motion.div className="pk-hand" role="group" aria-label="Your cards" exit={{ opacity: 0, y: 60, transition: { duration: 0.2 } }}>
      {cards.map((c, i) => <HandCard key={view.deck + c} {...{ c, i, mid, locked, nudge }} on={mine === c} onPick={() => choose(c)} />)}
    </motion.div>
  )
}

/** A card in your hand: dealt in turn, leans toward the pointer, and hops when you are reminded to vote. */
function HandCard({ c, i, mid, on, locked, nudge, onPick }) {
  const slot = useRef(null)
  const still = useReducedMotion()
  const [dealt, setDealt] = useState(false)
  const lean = { stiffness: 300, damping: 20 }
  const px = useMotionValue(0), py = useMotionValue(0)
  const rotateX = useSpring(px, lean), rotateY = useSpring(py, lean)
  useEffect(() => {
    if (!nudge || still) return
    const a = animate(slot.current, { y: [0, -30, 0] }, { duration: 0.45, delay: i * 0.05, repeat: 1, repeatDelay: 0.7, ease: ['easeOut', 'easeIn'] })
    return () => a.stop()
  }, [nudge, still])
  const follow = (e) => {
    if (still || locked || e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    py.set(((e.clientX - r.left) / r.width - 0.5) * 34)
    px.set(-((e.clientY - r.top) / r.height - 0.5) * 26)
  }
  const flat = () => { px.set(0); py.set(0) }
  const rest = Math.abs(i - mid) ** 2 * 0.9
  return (
    <div className="pk-slot" ref={slot}>
      <motion.button className={'pk-hand-card' + (on ? ' on' : '')} disabled={locked} aria-pressed={on} aria-label={SPOKEN[c] || c} title={SPOKEN[c]}
        style={{ rotateX, rotateY, transformPerspective: 500 }} onPointerMove={follow} onPointerLeave={flat}
        initial={{ y: 190, rotate: 30, scale: 0.8 }} animate={{ y: on ? rest - 30 : rest, rotate: on ? 0 : (i - mid) * 2.2, scale: on ? 1.08 : 1 }}
        whileHover={locked ? undefined : { y: on ? rest - 34 : rest - 18, scale: 1.1 }} whileTap={{ scale: 0.92 }}
        onAnimationComplete={() => setDealt(true)}
        transition={{ type: 'spring', stiffness: 380, damping: dealt ? 22 : 26, delay: dealt ? 0 : i * 0.035 }} onClick={onPick}>{c}</motion.button>
    </div>
  )
}

function Results({ view, summary, isHost, ticket, connected }) {
  const { cards } = DECKS[view.deck]
  // follows the switch between most voted and average until the host picks a card
  const [picked, setChoice] = useState(ticket?.final ?? null)
  const choice = picked ?? (summary ? (byAverage(view, summary) ? summary.nearest : summary.suggestion) : null)
  const [saving, setSaving] = useState(false)
  const nameOf = (id) => (id === view.me ? 'you' : view.players.find((p) => p.id === id)?.name)
  const base = flipTime(view.players.filter((p) => p.voted).length)
  const talk = [summary?.low, summary?.high].filter(Boolean)
  const points = choice != null ? numeric(choice) : null
  const jira = connected && !!ticket?.key && points != null
  const next = nextTicket(view)

  const accept = async (toJira) => {
    setSaving(true)
    try {
      if (toJira) {
        await useStore.getState().savePoints(ticket.key, points)
        toast(`Saved ${choice} to ${ticket.key}`, 'success')
      }
      await usePoker.getState().act('accept', { value: choice })
    } catch (e) {
      toast(toJira ? `Couldn't save ${ticket.key}. ${e.message}` : e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <motion.div className="pk-results" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={{ duration: 0.35, delay: 0.25 }}>
      <ul className="pk-groups">
        {summary?.groups.map((g) => (
          <li key={g.value}>
            <span className="pk-mini">{g.value}</span>
            <TallyMarks count={g.ids.length} height={28} delay={base} />
            <span className="pk-who muted">{names(g.ids.map(nameOf))}</span>
          </li>
        ))}
      </ul>
      <div className="pk-decide">
        {isHost && !summary.consensus && summary.average != null && summary.count > 1 && (
          <div className="pk-show" role="group" aria-label="Show the result as">
            {[['most', 'Most voted'], ['average', 'Average']].map(([id, label]) => {
              const on = (view.show || 'most') === id
              return (
                <button key={id} aria-pressed={on} className={on ? 'on' : ''} onClick={() => act('settings', { show: id })}>
                  {on && <motion.i layoutId="pk-show" transition={{ type: 'spring', stiffness: 420, damping: 32 }} />}<span>{label}</span>
                </button>
              )
            })}
          </div>
        )}
        {talk.length > 0 && !ticket?.final && (
          <p>Talk it through: {talk.map((g) => `${names(g.ids.map(nameOf))} said ${g.value}`).join(', ')}.</p>
        )}
        {ticket?.final && <p className="pk-final"><Icon name="check" size={16} /> Estimated at {ticket.final}</p>}
        {isHost && ticket && !ticket.final && summary && (
          <div className="pk-pick" role="group" aria-label="Final estimate">
            {cards.filter((c) => c !== '?' && c !== '☕').map((c) => (
              <button key={c} className={choice === c ? 'on' : ''} aria-pressed={choice === c} onClick={() => setChoice(c)}>{c}</button>
            ))}
          </div>
        )}
        {isHost && (
          <div className="pk-actions">
            {ticket && !ticket.final && summary && (jira ? (
              <>
                <button className="btn primary small" disabled={saving} onClick={() => accept(true)}>{saving ? <Spinner size={14} /> : `Save ${choice} to ${ticket.key}`}</button>
                <button className="ghost-btn small" disabled={saving} title="Keeps the estimate in this room without changing Jira" onClick={() => accept(false)}>Only in this room</button>
              </>
            ) : <button className="btn primary small" disabled={saving} onClick={() => accept(false)}>Agree on {choice}</button>)}
            {(ticket?.final || !ticket || !summary) && next && <button className="btn primary small" onClick={() => act('select', { ticket: next.id })}>Next ticket</button>}
            {ticket?.final && !next && <span className="strong">Every ticket is estimated</span>}
            <button className="ghost-btn small" onClick={() => act('revote')}><Icon name="refresh" size={15} /> Vote again</button>
          </div>
        )}
        {!isHost && !ticket?.final && <p className="muted small">The host sets the final estimate.</p>}
      </div>
    </motion.div>
  )
}

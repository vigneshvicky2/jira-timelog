import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { finished } from '../lib/burndown.js'
import { detail } from '../lib/sprint.js'
import { useStore } from '../store.js'
import Burndown from './Burndown.jsx'
import { Icon, Spinner } from './ui.jsx'

const OUT = [0.16, 1, 0.3, 1]
const INOUT = [0.65, 0, 0.35, 1]

/**
 * Shown once when a new sprint has started since the last visit, and on demand from the sprint card.
 * The old sprint's name is crossed out with the logo's orange slash (one tally closed), its
 * burndown draws itself when Jira has the hours, and the new sprint rises in with confetti.
 * A click or Esc skips the burndown, then closes.
 */
export default function SprintChange() {
  const change = useStore((s) => s.sprintChange)
  const splashDone = useStore((s) => s.splashDone)
  const sprint = useStore((s) => s.sprint)
  return (
    <AnimatePresence>
      {change && splashDone && <Overlay key={change.to} from={change.from} to={change.to} sub={detail(sprint)} />}
    </AnimatePresence>
  )
}

const cheer = () => useStore.setState((s) => ({ celebrate: s.celebrate + 1 }))

function Overlay({ from, to, sub }) {
  const burndown = useStore((s) => s.burndown) // undefined while loading, null when there is none
  // old: the finished sprint is struck through; wait: its burndown is still loading; then chart and new
  const [phase, setPhase] = useState('old')
  const [drawn, setDrawn] = useState(false)
  const [viewId, setViewId] = useState(null)
  const views = burndown?.views || []
  const view = views.find((v) => v.id === viewId) || views[0]
  const [hold, setHold] = useState(false) // pointing at the chart keeps it open
  const cheered = useRef(false)
  const close = () => useStore.getState().dismissSprintChange()
  const next = () => (phase === 'new' ? close() : setPhase('new'))
  const nextRef = useRef(next)
  nextRef.current = next

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); nextRef.current() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    let h
    if (phase === 'old') h = setTimeout(() => setPhase('wait'), 1900)
    if (phase === 'wait') {
      if (burndown === undefined) h = setTimeout(() => setPhase('new'), 6000)
      else setPhase(burndown ? 'chart' : 'new')
    }
    if (phase === 'chart' && drawn && !hold) h = setTimeout(() => setPhase('new'), 5000 + Math.min(3, view.jokes.length) * 3000)
    return () => clearTimeout(h)
  }, [phase, burndown, drawn, hold, view])
  useEffect(() => {
    if (phase !== 'new') return
    const confetti = cheered.current ? 0 : setTimeout(cheer, 500)
    const auto = setTimeout(close, 7600)
    return () => { clearTimeout(confetti); clearTimeout(auto) }
  }, [phase])
  const onDrawn = () => {
    setDrawn(true)
    if (finished(view) && !cheered.current) { cheered.current = true; cheer() }
  }

  return (
    <motion.div
      className="sprint-change" role="dialog" aria-modal="true" aria-label={`Sprint ${from} completed. New sprint ${to} started.`}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}
      onClick={next}
    >
      <div className={'sc-stack' + (phase === 'chart' ? ' charting' : '')}>
        {/* the sprint that just finished: rises in, gets struck through, steps back */}
        <motion.div layout="position" transition={{ duration: 0.6, ease: OUT }}>
        <motion.div
          className="sc-old"
          initial={{ opacity: 0, y: 24, scale: 1 }}
          animate={{ opacity: [0, 1, 1, 0.55], y: [24, 0, 0, -10], scale: [1, 1, 0.965, 0.88] }}
          transition={{ duration: 2.15, times: [0, 0.23, 0.6, 1], ease: OUT, delay: 0 }}
        >
          <motion.span className="sc-pill done" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.25, duration: 0.35 }}>
            <Icon name="check" size={14} /> Sprint complete
          </motion.span>
          <motion.span
            className="sc-old-name"
            initial={{ backgroundSize: '0% 100%' }}
            animate={{ backgroundSize: '100% 100%' }}
            transition={{ delay: 0.75, duration: 0.5, ease: INOUT }}
          >
            {from}
          </motion.span>
        </motion.div>
        </motion.div>

        <AnimatePresence mode="wait">
          {phase === 'wait' && burndown === undefined && (
            <motion.div key="wait" className="sc-sub sc-wait" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: 0.3 }}>
              <Spinner size={14} /> Adding up the sprint
            </motion.div>
          )}
          {phase === 'chart' && (
            <motion.div key="chart" className="sc-chart" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.86, y: -16, transition: { duration: 0.35, ease: INOUT } }} transition={{ duration: 0.5, ease: OUT }}>
              <Burndown key={view.id} name={burndown.name} view={view} views={views} onDrawn={onDrawn} onHold={setHold}
                onView={(id) => { setDrawn(false); setViewId(id) }} />
              <button className="sc-skip" onClick={(e) => { e.stopPropagation(); next() }}>{drawn ? 'Next' : 'Skip'}</button>
            </motion.div>
          )}
          {phase === 'new' && (
            <motion.div key="new" className="sc-new">
              <motion.span className="sc-pill new" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1, duration: 0.45, ease: OUT }}>
                <Icon name="flag" size={14} /> New sprint started
              </motion.span>
              <div className="sc-slot">
                <motion.div className="sc-new-name" initial={{ y: '105%' }} animate={{ y: 0 }} transition={{ delay: 0.25, duration: 0.65, ease: OUT }}>
                  {to}
                </motion.div>
              </div>
              {sub && (
                <motion.div className="sc-sub" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8, duration: 0.4 }}>
                  {sub}
                </motion.div>
              )}
              <motion.button
                className="sc-go" onClick={(e) => { e.stopPropagation(); close() }}
                initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1, duration: 0.5, ease: OUT }}
              >
                Let's go
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  )
}

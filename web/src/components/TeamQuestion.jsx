import { AnimatePresence, motion } from 'motion/react'
import { projectOf } from '../lib/team.js'
import { useStore } from '../store.js'
import { Icon, KeyChip, Modal } from './ui.jsx'

/** Asked once when the user's sprint tickets come from several projects, so Stint follows the right sprint. */
export default function TeamQuestion() {
  const ask = useStore((s) => s.teamAsk)
  const later = useStore((s) => s.teamLater)
  const ready = useStore((s) => s.splashDone && !s.sprintChange && !s.whatsNew)
  const issues = useStore((s) => s.sprintIssues)
  const { setTeam, askTeamLater } = useStore.getState()
  return (
    <AnimatePresence>
      {ask.length > 0 && !later && ready && (
        <Modal key="team" onClose={askTeamLater} width={440} label="Which is your team?">
          <div className="modal-head"><h2>Which is your team?</h2></div>
          <p className="muted small team-why">
            You have sprint tickets from more than one team. Stint follows your team's sprint and keeps the rest under “Other teams”.
          </p>
          <div className="team-opts">
            {ask.map((p) => {
              const own = issues.filter((i) => projectOf(i.key) === p)
              const sprints = [...new Set(own.map((i) => i.sprint).filter(Boolean))].join(' · ')
              return (
                <motion.button key={p} className="ticket-opt team-opt" whileTap={{ scale: 0.98 }} onClick={() => setTeam(p)}>
                  <KeyChip k={p} />
                  <span className="to-summary">{sprints || 'No open sprint'}</span>
                  <span className="muted small">{own.length} ticket{own.length === 1 ? '' : 's'}</span>
                  <Icon name="right" size={16} />
                </motion.button>
              )
            })}
          </div>
          <div className="row-actions">
            <span className="muted small">You can change this in Settings.</span>
            <button className="ghost-btn small" onClick={askTeamLater}>Not now</button>
          </div>
        </Modal>
      )}
    </AnimatePresence>
  )
}

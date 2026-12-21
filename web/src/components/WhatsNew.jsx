import { AnimatePresence, motion } from 'motion/react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store.js'
import { Icon } from './ui.jsx'

const OUT = [0.16, 1, 0.3, 1]
const fmtDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * Release notes shown once after an update (after the splash and any sprint celebration),
 * and again on demand from Settings → About. Entries live in lib/changelog.js.
 */
export default function WhatsNew() {
  const entries = useStore((s) => s.whatsNew)
  const splashDone = useStore((s) => s.splashDone)
  const sprintChange = useStore((s) => s.sprintChange)
  const show = entries?.length && splashDone && !sprintChange
  return createPortal(<AnimatePresence>{show && <Sheet key="wn" entries={entries} />}</AnimatePresence>, document.body)
}

function Sheet({ entries }) {
  const close = () => useStore.getState().dismissWhatsNew()
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const [latest, ...older] = entries
  let n = 0 // running index for the staggered entrance
  return (
    <motion.div className="scrim wn-scrim" onMouseDown={close}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
      <motion.div className="wn" role="dialog" aria-modal="true" aria-label={`What's new in Stint ${latest.version}`}
        onMouseDown={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: 40, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 16, scale: 0.98 }} transition={{ type: 'spring', stiffness: 300, damping: 30 }}>
        <div className="wn-hero">
          <div className="wn-glow" aria-hidden="true"><span /><span /><span /></div>
          <button className="icon-btn small wn-x" onClick={close} aria-label="Close"><Icon name="close" /></button>
          <motion.img src="/favicon.svg" alt="" className="wn-logo"
            initial={{ scale: 0.6, rotate: -12, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ delay: 0.1, type: 'spring', stiffness: 260, damping: 16 }} />
          <motion.div className="wn-pill" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.4, ease: OUT }}>
            <Icon name="sparkle" size={13} /> What's new · v{latest.version}
          </motion.div>
          <motion.h2 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.28, duration: 0.5, ease: OUT }}>
            {latest.title}
          </motion.h2>
          <motion.div className="wn-date" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>
            {fmtDate(latest.date)}
          </motion.div>
        </div>

        <div className="wn-body">
          <ul className="wn-list">
            {latest.items.map((it) => (
              <Item key={it.title} it={it} i={n++} />
            ))}
          </ul>
          {older.map((e) => (
            <section key={e.version} className="wn-older">
              <div className="set-title">v{e.version} · {e.title}</div>
              <ul className="wn-list compact">
                {e.items.map((it) => <Item key={it.title} it={it} i={n++} />)}
              </ul>
            </section>
          ))}
        </div>

        <motion.div className="wn-foot" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.45 + Math.min(n, 8) * 0.06, duration: 0.4, ease: OUT }}>
          <motion.button className="btn primary big wn-go" onClick={close} whileTap={{ scale: 0.97 }} autoFocus>
            Got it
          </motion.button>
        </motion.div>
      </motion.div>
    </motion.div>
  )
}

function Item({ it, i }) {
  return (
    <motion.li className="wn-item" initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }}
      transition={{ delay: 0.42 + Math.min(i, 8) * 0.06, duration: 0.45, ease: OUT }}>
      <span className="wn-ico"><Icon name={it.icon || 'sparkle'} size={18} /></span>
      <span>
        <span className="wn-t">{it.title}</span>
        <span className="wn-d">{it.text}</span>
      </span>
    </motion.li>
  )
}

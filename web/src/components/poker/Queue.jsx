import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { DECKS, numeric } from '../../../api/_lib/poker.js'
import { useStore } from '../../store.js'
import { Icon, Modal, Spinner } from '../ui.jsx'
import { Face } from './parts.jsx'

/** The next ticket without an estimate: after the current one, else from the top. */
export function nextTicket({ queue, current }) {
  const at = queue.findIndex((t) => t.id === current)
  return [...queue.slice(at + 1), ...queue.slice(0, Math.max(0, at))].find((t) => !t.final) || null
}

export default function Queue({ view, isHost, act, open, onClose }) {
  const [adding, setAdding] = useState(false)
  const done = view.queue.filter((t) => t.final)
  const points = done.reduce((a, t) => a + (numeric(t.final) ?? 0), 0)
  const watchers = view.players.filter((p) => p.watching && p.online)
  return (
    <>
      {open && <div className="pk-queue-scrim" onClick={onClose} />}
      <aside className={'pk-queue' + (open ? ' open' : '')}>
        <div className="pk-queue-head">
          <h2>Tickets</h2>
          {view.queue.length > 0 && <span className="muted small">{done.length} of {view.queue.length} estimated</span>}
          <button className="icon-btn small pk-queue-close" onClick={onClose} aria-label="Close tickets"><Icon name="close" /></button>
        </div>
        <ul className="pk-tickets">
          <AnimatePresence initial={false}>
            {view.queue.map((t) => {
              const now = t.id === view.current
              return (
                <motion.li key={t.id} layout className={now ? 'now' : ''} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
                  <button className="pk-t" disabled={!isHost} aria-current={now || undefined} onClick={() => { if (!now) act('select', { ticket: t.id }); onClose() }}>
                    <span className="pk-t-text">{t.key && <b>{t.key}</b>}<span>{t.summary}</span></span>
                    {t.final ? <motion.span className="pk-mini" initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 4 }} transition={{ type: 'spring', stiffness: 300, damping: 15 }}>{t.final}</motion.span>
                      : t.points != null && <span className="pk-was" title="Current estimate in Jira">{t.points}</span>}
                  </button>
                  {isHost && <button className="icon-btn tiny pk-t-x" aria-label={`Remove ${t.key || t.summary}`} onClick={() => act('removeTicket', { ticket: t.id })}><Icon name="close" size={14} /></button>}
                </motion.li>
              )
            })}
          </AnimatePresence>
          {!view.queue.length && <li className="pk-none muted">{isHost ? 'Tickets you add show up here for everyone.' : 'No tickets yet.'}</li>}
        </ul>
        {points > 0 && <div className="pk-total"><span>Estimated so far</span><strong>{points} points</strong></div>}
        {isHost && <button className="btn pk-add" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> Add tickets</button>}
        {isHost && (
          <div className="pk-set">
            <label>Cards
              <select value={view.deck} onChange={(e) => act('settings', { deck: e.target.value })}>
                {Object.entries(DECKS).map(([id, d]) => <option key={id} value={id}>{d.name}</option>)}
              </select>
            </label>
            <label><input type="checkbox" checked={view.auto} onChange={(e) => act('settings', { auto: e.target.checked })} /> Reveal when everyone has voted</label>
            <label><input type="checkbox" checked={view.remind !== false} onChange={(e) => act('settings', { remind: e.target.checked })} /> Remind people after 30 seconds</label>
          </div>
        )}
        {watchers.length > 0 && <div className="pk-watchers"><span className="muted small">Watching</span>{watchers.map((p) => <span key={p.id} title={p.name}><Face player={p} size={26} /></span>)}</div>}
      </aside>
      <AnimatePresence>{adding && <AddTickets view={view} act={act} onClose={() => setAdding(false)} />}</AnimatePresence>
    </>
  )
}

const parseLines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  const m = l.match(/^([A-Za-z][A-Za-z0-9_]*-\d+)\b[\s:–-]*(.*)$/)
  return m ? { key: m[1].toUpperCase(), summary: m[2] } : { summary: l }
})

function AddTickets({ view, act, onClose }) {
  const connected = useStore((s) => !!s.config)
  const [tab, setTab] = useState(connected ? 'next' : 'own')
  const [lists, setLists] = useState({}) // scope → { issues } | { error }
  const [chosen, setChosen] = useState(new Map())
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const have = new Set(view.queue.map((t) => t.key))
  const list = lists[tab]

  useEffect(() => {
    if (tab === 'own' || lists[tab]) return
    useStore.getState().pokerIssues(tab).then(
      (issues) => setLists((l) => ({ ...l, [tab]: { issues } })),
      (e) => setLists((l) => ({ ...l, [tab]: { error: e.message } })),
    )
  }, [tab, lists])

  const free = (list?.issues || []).filter((i) => !have.has(i.key))
  const all = free.length > 0 && free.every((i) => chosen.has(i.key))
  const toggle = (issues, on) => setChosen((c) => {
    const n = new Map(c)
    for (const i of issues) on ? n.set(i.key, i) : n.delete(i.key)
    return n
  })
  const tickets = tab === 'own' ? parseLines(text) : [...chosen.values()]
  const add = async () => {
    setBusy(true)
    if (await act('add', { tickets })) onClose()
    else setBusy(false)
  }

  return (
    <Modal onClose={onClose} width={560} label="Add tickets">
      <div className="modal-head">
        <h2>Add tickets</h2>
        <button className="icon-btn small" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
      </div>
      <div className="pk-tabs">
        {[...(connected ? [['next', 'Upcoming sprints'], ['open', 'This sprint']] : []), ['own', 'Type your own']].map(([id, label]) => (
          <button key={id} className={'chip' + (tab === id ? ' on' : '')} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'own' ? (
        <textarea className="pk-lines" autoFocus rows={7} value={text} onChange={(e) => setText(e.target.value)} aria-label="Tickets, one per line"
          placeholder={'One ticket per line\nWEB-241 Let people pay with a saved card\nSpike: compare map providers'} />
      ) : (
        <div className="pk-list">
          {!list && <div className="pk-list-msg"><Spinner size={20} /></div>}
          {list?.error && <div className="pk-list-msg error-text">{list.error}</div>}
          {list?.issues && !list.issues.length && <div className="pk-list-msg muted">{tab === 'next' ? 'No unfinished tickets in upcoming sprints.' : 'No unfinished tickets in this sprint.'}</div>}
          {free.length > 1 && <label className="pk-row all"><input type="checkbox" checked={all} onChange={(e) => toggle(free, e.target.checked)} /> Select all {free.length}</label>}
          {list?.issues?.map((i) => (
            <label key={i.key} className={'pk-row' + (have.has(i.key) ? ' in' : '')}>
              <input type="checkbox" disabled={have.has(i.key)} checked={have.has(i.key) || chosen.has(i.key)} onChange={(e) => toggle([i], e.target.checked)} />
              <b>{i.key}</b><span>{i.summary}</span>{i.points != null && <span className="pk-was" title="Current estimate in Jira">{i.points}</span>}
            </label>
          ))}
        </div>
      )}
      <p className="fine pk-note-fine">People with the room link can see the titles of tickets you add.</p>
      <button className="btn primary big" disabled={busy || !tickets.length} onClick={add}>
        {busy ? <Spinner size={18} /> : tickets.length ? `Add ${tickets.length} ticket${tickets.length === 1 ? '' : 's'}` : 'Add tickets'}
      </button>
    </Modal>
  )
}

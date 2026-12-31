import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { CALENDAR_SCRIPT } from '../lib/appsScript.js'
import { reminderFor } from '../lib/messages.js'
import { projectOf } from '../lib/team.js'
import { DEMO, useStore } from '../store.js'
import { Icon, Modal, Spinner } from './ui.jsx'

export default function Settings({ onClose }) {
  const config = useStore((s) => s.config)
  const me = useStore((s) => s.me)
  const settings = useStore((s) => s.settings)
  const saveSettings = useStore((s) => s.saveSettings)
  const loadCalendar = useStore((s) => s.loadCalendar)
  const calendarState = useStore((s) => s.calendarState)
  const calendarError = useStore((s) => s.calendarError)
  const meetingCount = useStore((s) => Object.values(s.meetings).reduce((a, l) => a + l.length, 0))
  const disconnect = useStore((s) => s.disconnect)
  const toast = useStore((s) => s.toast)
  const [urls, setUrls] = useState(settings.icsUrls.length ? settings.icsUrls : [''])
  const [confirm, setConfirm] = useState(false)
  const rem = settings.reminder

  const saveCalendars = async () => {
    saveSettings({ icsUrls: urls.map((u) => u.trim()).filter(Boolean) })
    await loadCalendar()
  }

  const setReminder = async (patch) => {
    if (patch.enabled) {
      if (!('Notification' in window)) return toast('This browser does not support notifications.', 'error')
      const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
      if (perm !== 'granted') return toast('Allow notifications for this site to get reminders.', 'error')
    }
    saveSettings({ reminder: { ...rem, ...patch } })
  }

  const test = () => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return toast('Turn on the reminder first.', 'error')
    const [title, body] = reminderFor(new Date(Date.now() + Math.floor(Math.random() * 30) * 86400000))
    new Notification(title, { body, icon: '/favicon.svg' })
  }

  return (
    <Modal onClose={onClose} width={600} label="Settings">
      <div className="modal-head">
        <h2>Settings</h2>
        <button className="icon-btn small" onClick={onClose} aria-label="Close settings"><Icon name="close" /></button>
      </div>

      <section className="set-sec">
        <div className="set-title">Account</div>
        <div className="account">
          <div className="avatar big">{(me?.displayName || '?').slice(0, 1)}</div>
          <div>
            <div className="strong">{me?.displayName || '—'}</div>
            <div className="muted small">{[config?.email, config?.site].filter(Boolean).join(' · ')}</div>
          </div>
          <button className={'ghost-btn danger' + (confirm ? ' solid' : '')} style={{ marginLeft: 'auto' }}
            onClick={() => {
              if (DEMO) { location.href = '/'; return }
              if (confirm) { disconnect(); onClose() } else setConfirm(true)
            }}>
            <Icon name="logout" size={15} /> {DEMO ? 'Leave demo' : confirm ? (config?.mode === 'oauth' ? 'Sign out?' : 'Remove key?') : config?.mode === 'oauth' ? 'Sign out' : 'Disconnect'}
          </button>
        </div>
      </section>

      <TeamPicker />

      <section className="set-sec">
        <div className="set-title">Reminders</div>
        <label className="switch-row">
          <div>
            <div className="strong"><Icon name="bell" size={15} /> Remind me to log time</div>
            <div className="muted small">A browser notification with a different fun message each day (while Stint is open in a tab).</div>
          </div>
          <Switch on={rem.enabled} onChange={(v) => setReminder({ enabled: v })} />
        </label>
        <AnimatePresence initial={false}>
          {rem.enabled && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}>
              <div className="rem-grid">
                <label className="field inline">
                  <span>Time</span>
                  <input type="time" value={rem.time} onChange={(e) => setReminder({ time: e.target.value })} />
                </label>
                <label className="switch-row compact">
                  <span>Weekdays only</span>
                  <Switch on={rem.weekdaysOnly} onChange={(v) => setReminder({ weekdaysOnly: v })} />
                </label>
                <button className="ghost-btn small" onClick={test}>Send a test</button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
      <section className="set-sec">
        <div className="set-title">Calendar</div>
        <p className="muted small">
          In Google Calendar open <strong>Settings → your calendar → Integrate calendar</strong> and copy
          the <strong>Secret address in iCal format</strong> (not the public one). Outlook “ICS” publish links work too. No Google sign-in needed.
        </p>
        {DEMO ? (
          <div className="muted small">The demo uses sample meetings.</div>
        ) : (
          <>
            <AnimatePresence initial={false}>
              {urls.map((u, i) => (
                <motion.div key={i} className="url-row" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                  <div className="search-box">
                    <Icon name="link" size={16} className="muted" />
                    <input value={u} onChange={(e) => setUrls(urls.map((x, j) => (j === i ? e.target.value : x)))}
                      placeholder="Secret iCal address or Apps Script /exec URL" />
                  </div>
                  {urls.length > 1 && (
                    <button className="icon-btn small" onClick={() => setUrls(urls.filter((_, j) => j !== i))}><Icon name="close" size={16} /></button>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>
            {urls.some(isPublicGoogle) && (
              <motion.div className="cal-warn" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
                This looks like the <strong>public</strong> address. For your own calendar use the <strong>Secret address in iCal format</strong>; it contains <code>/private-…/</code>.
              </motion.div>
            )}
            <ScriptGuide onCopied={() => toast('Script copied')} />
            <div className="row-actions">
              <button className="ghost-btn small" onClick={() => setUrls([...urls, ''])}><Icon name="plus" size={15} /> Add another calendar</button>
              <motion.button className="btn primary small" whileTap={{ scale: 0.96 }} onClick={saveCalendars} disabled={calendarState === 'loading'}>
                {calendarState === 'loading' ? <Spinner size={14} /> : 'Save & load'}
              </motion.button>
            </div>
            <div className={'cal-status ' + calendarState}>
              {calendarState === 'ok' && <><Icon name="check" size={15} /> Connected · {meetingCount} meetings around the selected days</>}
              {calendarState === 'error' && <>{calendarError}</>}
              {calendarState === 'none' && <>No calendar connected</>}
            </div>
          </>
        )}
      </section>

      <section className="set-sec">
        <div className="set-title">About</div>
        <div className="about">
          <img src="/favicon.svg" alt="" width="44" height="44" />
          <div>
            <div className="strong about-name">Stint <span className="muted small">v{__APP_VERSION__}</span></div>
            <div className="muted small">Built by Vignesh Kodiswaran</div>
          </div>
          <button className="ghost-btn" style={{ marginLeft: 'auto' }} onClick={() => { onClose(); useStore.getState().showWhatsNew() }}>
            <Icon name="sparkle" size={15} /> What's new
          </button>
        </div>
        <a className="about-link" href="https://github.com/vigneshvicky2/jira-timelog/releases" target="_blank" rel="noreferrer">
          <Icon name="github" size={18} />
          <span>
            <span className="strong">Get the Android app</span>
            <span className="muted small"> · latest APK on GitHub releases</span>
          </span>
          <Icon name="external" size={15} className="about-ext" />
        </a>
      </section>
    </Modal>
  )
}

/** Whose sprint Stint follows, for people who also get tickets from other teams. */
function TeamPicker() {
  const team = useStore((s) => s.team)
  const issues = useStore((s) => s.sprintIssues)
  const setTeam = useStore((s) => s.setTeam)
  const projects = [...new Set([...(team ? [team.key] : []), ...issues.map((i) => projectOf(i.key))])].sort()
  if (!projects.length) return null
  return (
    <section className="set-sec">
      <div className="set-title">Sprint</div>
      <label className="switch-row">
        <div>
          <div className="strong"><Icon name="flag" size={15} /> My team</div>
          <div className="muted small">Stint follows this project's sprint. Tickets from other teams stay in your list under “Other teams”.</div>
        </div>
        <select className="set-select" value={team?.key || ''} onChange={(e) => setTeam(e.target.value)}>
          {!team && <option value="" disabled>Choose</option>}
          {projects.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </label>
    </section>
  )
}

// Google "public" iCal links only work for calendars shared publicly (holidays etc. are fine).
const isPublicGoogle = (u) => /calendar\.google\.com\/calendar\/ical\/[^/]+\/public\//.test(u) && !/group\.v\.calendar\.google\.com/.test(decodeURIComponent(u))

/** Step-by-step setup for work accounts whose admin hid the "Secret address". */
function ScriptGuide({ onCopied }) {
  const [open, setOpen] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CALENDAR_SCRIPT)
      onCopied()
    } catch {
      /* clipboard blocked: the script is still visible to select */
    }
  }
  return (
    <div className="guide">
      <button type="button" className="guide-toggle" onClick={() => setOpen((v) => !v)}>
        <span>No “Secret address” on your work calendar?</span>
        <motion.span animate={{ rotate: open ? 90 : 0 }}><Icon name="right" size={16} /></motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="guide-body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }} style={{ overflow: 'hidden' }}>
            <p className="muted small">
              Your admin has turned it off. A tiny Apps Script in your own Google account can share your meeting titles and
              times with Stint instead. No Google sign-in or third-party app is involved.
            </p>
            <ol className="steps">
              <li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer">script.google.com → New project</a> while signed in to your work account.</li>
              <li>Delete the sample code and paste this script: <button type="button" className="chip copy-chip" onClick={copy}><Icon name="copy" size={14} /> Copy script</button></li>
              <li>Click <strong>Deploy → New deployment</strong>, choose type <strong>Web app</strong>, set <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>, then <strong>Deploy</strong> and allow access to your calendar.</li>
              <li>Copy the <strong>Web app URL</strong> (it ends in <code>/exec</code>), paste it above and click <strong>Save &amp; load</strong>.</li>
            </ol>
            <p className="muted tiny">
              Anyone with that URL can see your meeting titles and times (45 days back, 30 ahead), so keep it private like a password.
              If “Anyone” isn't offered, your admin blocks public scripts too and meetings can only come from the Android app.
            </p>
            <pre className="script-preview">{CALENDAR_SCRIPT}</pre>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function Switch({ on, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={'switch' + (on ? ' on' : '')} onClick={() => onChange(!on)}>
      <motion.span className="knob" layout transition={{ type: 'spring', stiffness: 700, damping: 35 }} />
    </button>
  )
}

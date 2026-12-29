import { create } from 'zustand'
import { DEMO, LS } from '../store.js'
import { createDemoRooms } from './pokerDemo.js'

const sessionKey = (code) => 'tl.poker.' + code
const NAME = DEMO ? 'tl.demo.pokerName' : 'tl.pokerName'

async function call(method, { room, id, secret, ...body }) {
  let res
  try {
    res = await fetch('/api/poker' + (method === 'GET' ? `?room=${room}&id=${id}` : ''), {
      method,
      headers: { 'x-stint': '1', 'content-type': 'application/json', ...(secret ? { 'x-poker-key': secret } : {}) },
      body: method === 'POST' ? JSON.stringify({ room, id, ...body }) : undefined,
      cache: 'no-store',
    })
  } catch {
    throw Object.assign(new Error("Can't reach the room. Check your connection."), { code: 'offline' })
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw Object.assign(new Error(data?.message || 'The room had a problem. Try again.'), { code: data?.error || 'server' })
  return data
}

const remote = {
  create: (p) => call('POST', { action: 'create', ...p }),
  join: (room, p) => call('POST', { action: 'join', room, ...p }),
  look: (room, s) => call('GET', { room, ...s }),
  act: (room, s, action, p) => call('POST', { ...p, action, room, ...s }).then((r) => r.view),
}
const rooms = DEMO ? createDemoRooms() : remote

let session = null // { code, id, secret }
let demoSession = null // demo rooms live in this page, so their seat does too
let timer = null
let lastChange = 0

export const usePoker = create((set, get) => {
  /** Keeps the newest view: a slow poll must not undo what a vote just showed. */
  const show = (code, view) => {
    if (session?.code !== code || !view) return
    const old = get().view
    if (old?.code === code && old.now > view.now) return
    const { now: _a, ...a } = old || {}
    const { now: _b, ...b } = view
    if (JSON.stringify(a) === JSON.stringify(b)) return set({ offline: false })
    lastChange = Date.now()
    const voting = old && old.round === view.round
    set({ view: { ...view, skew: view.now - Date.now() }, status: 'live', offline: false, ...(voting ? {} : { picked: undefined }) })
  }

  const lost = (e) => {
    LS.del(sessionKey(session.code))
    session = null
    clearTimeout(timer)
    set({ view: null, status: e.code === 'no_room' ? 'closed' : 'join', error: e.code === 'no_room' ? e.message : null })
  }

  async function poll() {
    clearTimeout(timer)
    const s = session
    if (!s) return
    try {
      show(s.code, await rooms.look(s.code, s))
    } catch (e) {
      if (session !== s) return
      if (e.code === 'no_room' || e.code === 'not_joined') return lost(e)
      set({ offline: true })
    }
    if (session !== s) return
    clearTimeout(timer)
    timer = setTimeout(poll, delay())
  }

  function delay() {
    const { view, offline } = get()
    if (offline) return 3000
    if (view?.revealAt && !view.revealed) return Math.max(60, Math.min(1200, view.revealAt - (Date.now() + view.skew) + 40))
    if (document.hidden) return 8000
    if (DEMO) return 350
    return Date.now() - lastChange > 180_000 ? 3000 : 1200 // a quiet room is asked less often
  }

  const start = (code, { id, secret }, view) => {
    session = { code, id, secret }
    if (DEMO) demoSession = session
    else LS.set(sessionKey(code), { id, secret })
    set({ view: null, picked: undefined, error: null })
    if (view) show(code, view)
    poll()
  }

  document.addEventListener('visibilitychange', () => !document.hidden && session && poll())

  return {
    /** closed | join | loading | live */
    status: 'loading',
    view: null,
    error: null,
    offline: false,
    /** The card just tapped, shown before the server confirms it. undefined = follow the view. */
    picked: undefined,
    name: LS.get(NAME, ''),

    async createRoom(name, deck) {
      const r = await rooms.create({ name, deck })
      LS.set(NAME, name)
      set({ name })
      start(r.view.code, r, r.view)
      return r.view.code
    },
    /** Opens the room in the address bar: straight in if this browser already joined it. */
    enter(code) {
      if (session?.code === code) return
      const saved = DEMO ? (demoSession?.code === code ? demoSession : null) : LS.get(sessionKey(code), null)
      if (saved) {
        set({ status: 'loading' })
        start(code, saved)
      } else set({ status: DEMO ? 'closed' : 'join', view: null, error: null })
    },
    async joinRoom(code, name, watching) {
      try {
        const r = await rooms.join(code, { name, watching })
        LS.set(NAME, name)
        set({ name })
        start(code, r, r.view)
      } catch (e) {
        if (e.code === 'no_room') set({ status: 'closed', error: e.message })
        else throw e
      }
    },
    /** Stops listening but keeps the seat, for a trip to the timesheet. */
    pause() {
      session = null
      clearTimeout(timer)
      set({ view: null, status: 'loading', picked: undefined })
    },
    async leave() {
      const s = session
      if (!s) return
      get().pause()
      demoSession = null
      LS.del(sessionKey(s.code))
      await rooms.act(s.code, s, 'leave').catch(() => {})
    },
    async act(action, payload) {
      const s = session
      if (!s) return
      try {
        show(s.code, await rooms.act(s.code, s, action, payload))
        if (action === 'reveal') poll()
      } catch (e) {
        if (session !== s) return
        if (e.code === 'no_room' || e.code === 'not_joined') lost(e)
        throw e
      }
    },
    async vote(value) {
      set({ picked: value })
      try {
        await get().act('vote', { value })
      } finally {
        if (get().picked === value) set({ picked: undefined })
      }
    },
  }
})

// Sprint poker rooms: the rules, independent of where a room is stored.
// The server runs this over Redis (or memory for local runs); demo mode runs the same code in the
// page. So: no Node imports here.
//
// A room is one hash, with one field per thing that changes on its own, so people voting at the
// same moment never overwrite each other:
//   meta        { host, deck, round, revealAt, current, remind, show, party }   written by the host only
//   queue       [{ id, key, summary, points, final }]            written by the host only
//   p:<id>      { name, color, secret, watching, joined }
//   s:<id>      last time we heard from them
//   v:<id>      { r: round, v: card }
//   e:<id>      their latest few throws and reactions
//   nudge       { id, round, t, by, auto, to }                   the latest reminder to vote
// Unrevealed votes never leave the server: a view only says who has voted.

export const DECKS = {
  fib: { name: 'Fibonacci', cards: ['0', '½', '1', '2', '3', '5', '8', '13', '21', '?', '☕'] },
  pow: { name: 'Powers of 2', cards: ['1', '2', '4', '8', '16', '32', '?', '☕'] },
  shirt: { name: 'T-shirt', cards: ['XS', 'S', 'M', 'L', 'XL', '?', '☕'] },
}
export const THROWS = ['🍅', '🚀', '☕', '❤️', '🎯', '🧦']
export const REACTIONS = ['👍', '😂', '🤔', '🔥', '👏']
export const COUNTDOWN = 2400
export const NUDGE_GAP = 10_000
export const COLORS = 8

const AWAY_MS = 75_000 // background tabs may only get to poll once a minute
const GONE_MS = 10 * 60_000
const HEARTBEAT_MS = 20_000
const MAX_PLAYERS = 40
const MAX_TICKETS = 60
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

export class PokerError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}
const bad = (m) => new PokerError(400, 'invalid', m)

const random = (n) => {
  let out = ''
  while (out.length < n) {
    for (const b of crypto.getRandomValues(new Uint8Array(n))) {
      // skip bytes past the last full multiple, so every character is equally likely
      if (b < 248 && out.length < n) out += ALPHABET[b % 31]
    }
  }
  return out
}
export const isCode = (c) => typeof c === 'string' && /^[a-z2-9]{10}$/.test(c)
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

export const numeric = (card) => {
  if (card === '½') return 0.5
  const n = Number(card)
  return card !== '' && Number.isFinite(n) ? n : null
}

/** What the revealed [votes] ([{ id, value }]) say, or null when nobody picked an estimate. */
export function summarize(votes, deckId) {
  const cards = DECKS[deckId].cards
  const real = votes.filter((x) => x.value && x.value !== '?' && x.value !== '☕')
  if (!real.length) return null
  const groups = cards
    .map((value) => ({ value, ids: real.filter((x) => x.value === value).map((x) => x.id) }))
    .filter((g) => g.ids.length)
  const top = Math.max(...groups.map((g) => g.ids.length))
  const most = groups.filter((g) => g.ids.length === top).map((g) => g.value)
  const nums = real.map((x) => numeric(x.value))
  const average = nums.every((n) => n != null) ? nums.reduce((a, b) => a + b, 0) / nums.length : null
  // the card closest to the average, or to the middle vote when cards aren't numbers; the bigger one if two are as close
  const sorted = real.map((x) => cards.indexOf(x.value)).sort((a, b) => a - b)
  const middle = sorted[Math.floor(sorted.length / 2)]
  const away = (c) => (average != null ? Math.abs(numeric(c) - average) : Math.abs(cards.indexOf(c) - middle))
  const closest = (list) => list.reduce((best, c) => (away(c) <= away(best) ? c : best))
  // who should explain their card: the lowest and highest votes, unless that is what most people said
  const outlier = (g) => (groups.length > 1 && g.ids.length * 2 <= real.length ? g : null)
  return {
    groups, average, count: real.length,
    /** the most voted cards (several when tied), the one to suggest, and the card to suggest when going by average */
    most, votes: top, suggestion: closest(most), nearest: average != null ? closest(cards.filter((c) => numeric(c) != null)) : null,
    consensus: groups.length === 1 && real.length > 1,
    low: outlier(groups[0]), high: outlier(groups.at(-1)),
  }
}

/** [store]: { read(code) -> {field: value} | null, write(code, {field: value}), remove(code, [field]) } */
export function createRooms(store) {
  async function load(code) {
    if (!isCode(code)) throw new PokerError(404, 'no_room', 'That room link is not valid. Ask for a new one.')
    const h = await store.read(code)
    if (!h?.meta) throw new PokerError(404, 'no_room', 'This room has closed. Rooms close a day after they were last used.')
    return h
  }
  const playersOf = (h) =>
    Object.keys(h).filter((k) => k.startsWith('p:')).map((k) => ({ id: k.slice(2), ...h[k], seen: h['s:' + k.slice(2)] || 0 }))

  function view(code, h, me, now) {
    const { meta } = h
    const revealed = !!meta.revealAt && now >= meta.revealAt
    const players = playersOf(h)
      .filter((p) => p.id === me || now - p.seen < GONE_MS)
      .sort((a, b) => a.joined - b.joined || a.id.localeCompare(b.id))
      .map((p) => {
        const v = h['v:' + p.id]
        const voted = !!v && v.r === meta.round && !!v.v
        return {
          id: p.id, name: p.name, color: p.color, watching: !!p.watching, online: now - p.seen < AWAY_MS,
          voted, value: voted && (revealed || p.id === me) ? v.v : null,
        }
      })
    const events = Object.keys(h).filter((k) => k.startsWith('e:')).flatMap((k) => h[k].map((e) => ({ ...e, from: k.slice(2) })))
      .filter((e) => now - e.t < 15_000).sort((a, b) => a.t - b.t)
    // the count of agreements would give the result away during the countdown
    return { code, now, me, ...meta, party: revealed ? meta.party || 0 : null, revealed, queue: h.queue || [], players, events, nudge: h.nudge?.round === meta.round ? h.nudge : null }
  }

  const newPlayer = (h, name, now, watching) => {
    name = text(name, 32)
    if (!name) throw bad('Enter your name.')
    const others = playersOf(h)
    if (others.length >= MAX_PLAYERS) throw new PokerError(409, 'full', 'This room is full.')
    const id = random(8)
    return { id, secret: random(24), fields: (secret) => ({
      ['p:' + id]: { name, color: others.length % COLORS, secret, watching: !!watching, joined: now }, ['s:' + id]: now,
    }) }
  }

  function auth(h, id, secret) {
    const p = typeof id === 'string' && Object.hasOwn(h, 'p:' + id) ? h['p:' + id] : null
    if (!p || p.secret !== secret) throw new PokerError(403, 'not_joined', 'Join the room to take part.')
    return p
  }

  const cleanTicket = (t) => {
    const key = /^[A-Z][A-Z0-9_]*-\d+$/.test(t?.key || '') ? t.key.slice(0, 40) : ''
    const summary = text(t?.summary, 200)
    if (!key && !summary) throw bad('A ticket needs a title.')
    return { id: random(6), key, summary, points: Number.isFinite(t.points) ? t.points : null, final: null }
  }

  const HOST_ONLY = new Set(['revote', 'select', 'add', 'removeTicket', 'accept', 'settings'])

  /** Each returns the fields to write. */
  const actions = {
    vote(h, me, { value }) {
      const { meta } = h
      if (meta.revealAt) throw new PokerError(409, 'closed', 'Cards are already being revealed.')
      if (h['p:' + me].watching) throw bad('You are watching. Take a seat to vote.')
      if (value !== null && !DECKS[meta.deck].cards.includes(value)) throw bad('That card is not in this deck.')
      return { ['v:' + me]: { r: meta.round, v: value } }
    },
    /** Anyone can turn the cards over once everyone has voted; only the host can do it sooner. */
    reveal(h, me, _, now) {
      if (h.meta.revealAt) return {}
      const voted = (p) => h['v:' + p.id]?.r === h.meta.round && !!h['v:' + p.id].v
      const players = playersOf(h)
      if (!players.some(voted)) throw bad('Nobody has voted yet.')
      if (h.meta.host !== me && players.some((p) => !p.watching && now - p.seen < AWAY_MS && !voted(p))) {
        throw new PokerError(403, 'too_early', 'Not everyone has voted yet. Only the host can reveal early.')
      }
      const agreed = summarize(players.filter(voted).map((p) => ({ id: p.id, value: h['v:' + p.id].v })), h.meta.deck)?.consensus
      return { meta: { ...h.meta, revealAt: now + COUNTDOWN, party: (h.meta.party || 0) + (agreed ? 1 : 0) } }
    },
    revote: (h) => ({ meta: { ...h.meta, round: h.meta.round + 1, revealAt: null } }),
    select(h, me, { ticket }) {
      if (ticket !== null && !(h.queue || []).some((t) => t.id === ticket)) throw bad('That ticket is no longer in the list.')
      return { meta: { ...h.meta, current: ticket, round: h.meta.round + 1, revealAt: null } }
    },
    add(h, me, { tickets }) {
      if (!Array.isArray(tickets) || !tickets.length) throw bad('Pick at least one ticket.')
      const queue = h.queue || []
      const have = new Set(queue.map((t) => t.key).filter(Boolean))
      const fresh = tickets.slice(0, MAX_TICKETS).map(cleanTicket).filter((t) => !t.key || (!have.has(t.key) && have.add(t.key)))
      if (queue.length + fresh.length > MAX_TICKETS) throw bad(`A room holds up to ${MAX_TICKETS} tickets.`)
      const out = { queue: [...queue, ...fresh] }
      // the first tickets added go straight on the table, unless a vote is already under way
      if (!h.meta.current && fresh.length && !h.meta.revealAt) out.meta = { ...h.meta, current: fresh[0].id }
      return out
    },
    removeTicket(h, me, { ticket }) {
      const out = { queue: (h.queue || []).filter((t) => t.id !== ticket) }
      if (h.meta.current === ticket) out.meta = { ...h.meta, current: null, round: h.meta.round + 1, revealAt: null }
      return out
    },
    accept(h, me, { value }) {
      const { meta } = h
      if (!DECKS[meta.deck].cards.includes(value)) throw bad('That card is not in this deck.')
      if (!meta.current) throw bad('No ticket is on the table.')
      return { queue: (h.queue || []).map((t) => (t.id === meta.current ? { ...t, final: value } : t)) }
    },
    settings(h, me, { deck, remind, show }) {
      const meta = { ...h.meta }
      if (typeof remind === 'boolean') meta.remind = remind
      if (show === 'most' || show === 'average') meta.show = show
      if (deck !== undefined && deck !== meta.deck) {
        if (!Object.hasOwn(DECKS, deck)) throw bad('Unknown deck.')
        Object.assign(meta, { deck, round: meta.round + 1, revealAt: null })
      }
      return { meta }
    },
    /** Reminds everyone at the table who hasn't voted. For the host, and people who have voted themselves. */
    nudge(h, me, { auto }, now) {
      const { meta } = h
      const voted = (id) => h['v:' + id]?.r === meta.round && !!h['v:' + id].v
      if (meta.revealAt) throw new PokerError(409, 'closed', 'Cards are already being revealed.')
      if (meta.host !== me && !voted(me)) throw bad('Vote first, then remind the others.')
      if (h.nudge && now - h.nudge.t < NUDGE_GAP) throw new PokerError(409, 'just_reminded', 'They were reminded a moment ago.')
      const to = playersOf(h).filter((p) => (auto || p.id !== me) && !p.watching && now - p.seen < AWAY_MS && !voted(p.id)).map((p) => p.id)
      if (!to.length) throw bad('Everyone else has voted.')
      return { nudge: { id: random(8), round: meta.round, t: now, by: me, auto: !!auto, to } }
    },
    fling(h, me, { kind, to = null }, now) {
      if (!(to ? THROWS : REACTIONS).includes(kind)) throw bad('Unknown reaction.')
      if (to && !Object.hasOwn(h, 'p:' + to)) throw bad('They have left the room.')
      return { ['e:' + me]: [...(h['e:' + me] || []).slice(-5), { id: random(8), kind, to, t: now }] }
    },
    profile: (h, me, { watching }) => ({ ['p:' + me]: { ...h['p:' + me], watching: !!watching }, ['v:' + me]: { r: 0, v: null } }),
    /** Anyone can take over once the host has gone quiet. */
    claim(h, me, _, now) {
      const { host } = h.meta
      if (h['p:' + host] && now - (h['s:' + host] || 0) < AWAY_MS) throw new PokerError(409, 'has_host', 'The host is still here.')
      return { meta: { ...h.meta, host: me } }
    },
  }

  return {
    async create({ name, deck = 'fib' } = {}, now = Date.now()) {
      if (!Object.hasOwn(DECKS, deck)) throw bad('Unknown deck.')
      const code = random(10)
      const p = newPlayer({}, name, now)
      const h = { meta: { host: p.id, deck, round: 1, revealAt: null, current: null, remind: true, party: crypto.getRandomValues(new Uint8Array(1))[0] }, queue: [], ...p.fields(p.secret) }
      await store.write(code, h)
      return { id: p.id, secret: p.secret, view: view(code, h, p.id, now) }
    },
    async join(code, { name, watching } = {}, now = Date.now()) {
      const h = await load(code)
      const p = newPlayer(h, name, now, watching)
      const fields = p.fields(p.secret)
      await store.write(code, fields)
      return { id: p.id, secret: p.secret, view: view(code, { ...h, ...fields }, p.id, now) }
    },
    async look(code, id, secret, now = Date.now()) {
      const h = await load(code)
      auth(h, id, secret)
      if (now - (h['s:' + id] || 0) > HEARTBEAT_MS) {
        h['s:' + id] = now
        await store.write(code, { ['s:' + id]: now })
      }
      return view(code, h, id, now)
    },
    async act(code, id, secret, action, payload = {}, now = Date.now()) {
      const h = await load(code)
      auth(h, id, secret)
      if (action === 'leave') {
        const next = playersOf(h).filter((p) => p.id !== id && now - p.seen < AWAY_MS).sort((a, b) => a.joined - b.joined)[0]
        if (h.meta.host === id && next) await store.write(code, { meta: { ...h.meta, host: next.id } })
        await store.remove(code, ['p:', 's:', 'v:', 'e:'].map((k) => k + id))
        return null
      }
      if (!Object.hasOwn(actions, action)) throw bad('Unknown action.')
      if (HOST_ONLY.has(action) && h.meta.host !== id) throw new PokerError(403, 'host_only', 'Only the host can do that.')
      const fields = { ...actions[action](h, id, payload || {}, now), ['s:' + id]: now }
      await store.write(code, fields)
      return view(code, { ...h, ...fields }, id, now)
    },
  }
}

/** Rooms in this process: local runs, tests and demo mode. */
export function memoryStore() {
  const rooms = new Map()
  const copy = (o) => JSON.parse(JSON.stringify(o))
  return {
    read: async (code) => (rooms.has(code) ? copy(rooms.get(code)) : null),
    write: async (code, fields) => void rooms.set(code, { ...rooms.get(code), ...copy(fields) }),
    remove: async (code, fields) => fields.forEach((f) => delete rooms.get(code)?.[f]),
    count: async () => 1,
  }
}

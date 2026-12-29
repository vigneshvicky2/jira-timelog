import { DECKS, THROWS, createRooms, memoryStore } from '../../api/_lib/poker.js'

// Sprint poker for ?demo: the real room rules running in this page, with teammates who vote by themselves.
const TEAM = ['Priya', 'Sam', 'Mei', 'Jonas', 'Ana']
const pick = (list) => list[Math.floor(Math.random() * list.length)]

export function createDemoRooms() {
  const rooms = createRooms(memoryStore())
  let stop = () => {}

  function animate(code, you) {
    const bots = []
    const plans = new Map() // `${round}:${bot}` → when to vote
    let lastCurrent
    let agreed = 0 // where the team is heading on this ticket
    let firstRound = 0 // the round this ticket came to the table
    let round = 0
    let tickets = 0
    let waitingSince = 0

    TEAM.forEach((name, i) => setTimeout(() => rooms.join(code, { name }).then((b) => bots.push(b), () => {}), 900 + i * 650))

    const timer = setInterval(async () => {
      if (document.hidden) return
      for (const [i, bot] of bots.entries()) {
        try {
          const v = await rooms.look(code, bot.id, bot.secret)
          const cards = DECKS[v.deck].cards.filter((c) => c !== '?' && c !== '☕')
          if (v.current !== lastCurrent) {
            lastCurrent = v.current
            agreed = 2 + Math.floor(Math.random() * (cards.length - 4))
            firstRound = v.round
            if (v.current) tickets++
          }
          if (v.round !== round) {
            round = v.round
            waitingSince = 0
          }
          // Ana nods off on the first ticket, so there is someone to remind
          const dozing = i === 4 && tickets === 1 && v.round === firstRound
          const plan = `${v.round}:${bot.id}`
          if (!plans.has(plan)) plans.set(plan, Date.now() + 1200 + Math.random() * 5000)
          const me = v.players.find((p) => p.id === bot.id)
          if (v.current && !v.revealAt && !me.voted && Date.now() > plans.get(plan) + (dozing && !v.nudge ? 45_000 : 0)) {
            // they disagree the first time round and settle once they have talked
            const off = v.round > firstRound ? 0 : i === 1 ? 2 : i === 3 ? -1 : 0
            await rooms.act(code, bot.id, bot.secret, 'vote', { value: cards[Math.max(0, Math.min(cards.length - 1, agreed + off))] })
          }
          // and when only you are left, Priya reminds you
          if (i === 0) {
            const onlyYou = !v.revealAt && v.current && v.players.filter((p) => !p.watching && !p.voted).map((p) => p.id).join() === you
            waitingSince = onlyYou ? waitingSince || Date.now() : 0
            if (onlyYou && !v.nudge?.to.includes(you) && Date.now() - waitingSince > 9000) await rooms.act(code, bot.id, bot.secret, 'nudge')
          }
          if (Math.random() < 0.004) await rooms.act(code, bot.id, bot.secret, 'fling', { kind: pick(THROWS), to: pick([you, ...bots.map((b) => b.id)].filter((x) => x !== bot.id)) })
        } catch {
          /* the room was left */
        }
      }
    }, 300)
    return () => clearInterval(timer)
  }

  return {
    async create(p) {
      const r = await rooms.create(p)
      stop()
      stop = animate(r.view.code, r.id)
      return r
    },
    join: (code, p) => rooms.join(code, p),
    look: (code, s) => rooms.look(code, s.id, s.secret),
    act: (code, s, action, payload) => rooms.act(code, s.id, s.secret, action, payload),
  }
}

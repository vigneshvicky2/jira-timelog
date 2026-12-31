import { addDays, fmtDay, fromIso, iso, isWeekend } from './time.js'
import { hoursJokes, pointsJokes } from './burndownJokes.js'

// The finished sprint's burndown for the sprint-end animation, seen two ways:
// story points like Jira's own chart, and estimated hours left, which follows logged time and so
// also says something about teams that close every ticket on the last day.

const LEAVE = /time\s*off/i
/** The sprint's shared time-off ticket isn't sprint work. */
export const isWork = (t) => !LEAVE.test(t.summary || '')

/**
 * [sprint]: { name, start, end, closed } (ISO; closed = when it was completed, if known).
 * [tickets]: { summary, estimate, logs: [{ date, seconds }], doneAt } with estimate in seconds and
 * doneAt (ISO) only for finished tickets.
 * Returns null when there is nothing to draw (no dates or no estimates), otherwise
 * { name, points: [{ date, left }], total, left, logged, done, tickets }. The first point is the
 * start of the sprint, the others the end of each workday; weekend work counts on the next one.
 */
export function buildBurndown(sprint, tickets) {
  const closing = sprint?.closed || sprint?.end
  if (!sprint?.start || !closing) return null
  const work = tickets.filter(isWork)
  const first = iso(new Date(sprint.start))
  const closeAt = new Date(closing)
  let last = iso(closeAt)
  // Closed in the morning: that day only counts if someone still worked on it.
  if (closeAt.getHours() < 12 && last > first && !work.some((t) => t.logs.some((l) => l.date === last))) last = addDays(last, -1)

  const days = []
  for (let d = first; d <= last; d = addDays(d, 1)) if (!isWeekend(d)) days.push(d)
  if (days.length < 2) return null

  const spent = (t, ok) => t.logs.reduce((a, l) => (ok(l.date) ? a + l.seconds : a), 0)
  // Each ticket stops at zero, so going over on one doesn't hide work left on another.
  const leftOn = (t, ok, done) => (done ? 0 : Math.max(0, (t.estimate || 0) - spent(t, ok)))
  const sum = (f) => work.reduce((a, t) => a + f(t), 0)
  const doneBy = (t, d) => !!t.doneAt && iso(new Date(t.doneAt)) <= d
  const doneAtClose = (t) => doneBy(t, last) || (!!t.doneAt && Date.parse(t.doneAt) <= closeAt.getTime())

  const total = sum((t) => leftOn(t, (d) => d < first, !!t.doneAt && iso(new Date(t.doneAt)) < first))
  if (!total) return null
  const points = [{ date: first, left: total }]
  days.forEach((day, i) => {
    const final = i === days.length - 1
    const until = final ? last : day
    points.push({ date: day, left: sum((t) => leftOn(t, (d) => d <= until, final ? doneAtClose(t) : doneBy(t, day))) })
  })
  return {
    name: sprint.name,
    points,
    total,
    left: points[points.length - 1].left,
    logged: sum((t) => spent(t, (d) => d >= first && d <= last)),
    done: work.filter(doneAtClose).length,
    tickets: work.length,
  }
}

/** A sprint counts as finished with at most 2% of its hours left. */
export const finished = (b) => b.left <= b.total * 0.02

/** The sprint a burndown is for: the one called [name], or without it the last closed one of [project]. */
export function pickSprint(issues, project, name) {
  const groups = new Map()
  for (const { key, sprints } of issues) {
    for (const s of sprints) {
      if (name ? s.name !== name : s.state !== 'closed') continue
      const g = groups.get(s.id) || { sprint: s, n: 0 }
      if (key.split('-')[0] === project) g.n++
      groups.set(s.id, g)
    }
  }
  const at = (g) => Date.parse(g.sprint.completeDate || g.sprint.endDate || 0)
  // A single ticket of ours in some other team's sprint doesn't make that sprint ours.
  const all = [...groups.values()].sort((a, b) => at(b) - at(a))
  return (all.find((g) => g.n > 1) || all[0])?.sprint || null
}

const dayLabel = (d) => fmtDay(d, { weekday: 'short', day: 'numeric', month: 'short' })
const tickLabel = (d) => fmtDay(d, { day: 'numeric', month: 'short' })
/** About four of [days] ({ x, date }) as axis labels, counted back from the last. */
function axis(days) {
  const every = Math.max(1, Math.ceil((days.length - 1) / 3))
  return days.filter((_, i) => (days.length - 1 - i) % every === 0).map(({ x, date }) => ({ x, label: tickLabel(date) }))
}

/*
 * A view is what the chart draws; x runs from 0 (sprint start) to 1 (sprint end):
 * { id, tab, unit, line: [{ x, v }], days: [{ x, v, label }], ticks, weekends: [[x0, x1]],
 *   total, left, leftLabel, stats(x), jokes }
 */

/** The hours burndown [b] from buildBurndown as a view; its axis has workdays only. */
export function hoursView(b) {
  const n = b.points.length - 1
  const hours = (s) => `${Math.round(s / 3600)}h`
  const days = b.points.map((p, i) => ({ x: i / n, v: p.left / 3600, date: p.date, label: i ? dayLabel(p.date) : 'Sprint start' }))
  return {
    id: 'hours', tab: 'Hours', unit: 'h', leftLabel: 'Hours left',
    line: days, days, ticks: axis(days.slice(1)), weekends: [],
    total: b.total / 3600, left: b.left / 3600,
    stats: (x) => [['Planned', hours(b.total)], ['Logged', hours(b.logged * x)], ['Tickets done', `${Math.round(b.done * x)} of ${b.tickets}`]],
    jokes: hoursJokes(b),
  }
}

/**
 * Jira's story points burndown, rebuilt from ticket history; null without dates or points.
 * [tickets] are the ones with points: { points, done, created, history: [{ at, field, from }] },
 * the current state plus what each change to 'points', 'done' or 'inSprint' replaced (ms times).
 * [all] is how many tickets the sprint had.
 */
export function pointsView(sprint, tickets, all) {
  const start = Date.parse(sprint?.start), end = Date.parse(sprint?.closed || sprint?.end)
  if (!(end > start) || !tickets.length) return null
  const stateAt = (t, at) => {
    if (t.created > at) return { points: 0, done: false, inSprint: false }
    const s = { points: t.points, done: t.done, inSprint: true }
    for (const c of [...t.history].sort((a, b) => b.at - a.at)) if (c.at > at) s[c.field] = c.from
    return s
  }
  const sum = (at, f) => tickets.reduce((a, t) => a + f(stateAt(t, at)), 0)
  const leftAt = (at) => sum(at, (s) => (s.inSprint && !s.done ? s.points : 0))
  const doneAt = (at) => sum(at, (s) => (s.inSprint && s.done ? s.points : 0))
  const x = (at) => (at - start) / (end - start)

  const times = [...new Set(tickets.flatMap((t) => [t.created, ...t.history.map((c) => c.at)]))].filter((at) => at > start && at <= end).sort((a, b) => a - b)
  const steps = [{ at: start, v: leftAt(start) }]
  for (const at of times) {
    const v = leftAt(at)
    if (v !== steps[steps.length - 1].v) steps.push({ at, v })
  }
  const total = Math.max(...steps.map((s) => s.v))
  if (!total) return null
  // across to each change, then straight up or down, like Jira draws it
  const line = steps.flatMap((s, i) => (i ? [{ x: x(s.at), v: steps[i - 1].v }, { x: x(s.at), v: s.v }] : [{ x: 0, v: s.v }]))
  const left = steps[steps.length - 1].v
  line.push({ x: 1, v: left })

  const days = [], weekends = []
  const midnight = (d) => fromIso(d).getTime()
  for (let d = iso(new Date(start)); midnight(d) < end; d = addDays(d, 1)) {
    const until = Math.min(end, midnight(addDays(d, 1)) - 1)
    days.push({ x: x(until), v: leftAt(until), date: d, label: dayLabel(d) })
    if (isWeekend(d)) {
      const from = Math.max(0, x(midnight(d)))
      const last = weekends[weekends.length - 1]
      if (last && from - last[1] < 1e-6) last[1] = x(until + 1)
      else weekends.push([from, Math.min(1, x(until + 1))])
    }
  }
  return {
    id: 'points', tab: 'Story points', unit: '', leftLabel: 'Points left',
    line, days, ticks: axis(days), weekends,
    total, left,
    stats: (p) => [['Committed', total], ['Done', doneAt(start + p * (end - start))], ['With points', `${tickets.length} of ${all}`]],
    jokes: pointsJokes({ name: sprint.name, steps, start, end, total, left, pointed: tickets.length, all }),
  }
}

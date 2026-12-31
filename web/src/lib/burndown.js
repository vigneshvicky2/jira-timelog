import { addDays, iso, isWeekend } from './time.js'

// The finished sprint's burndown in estimated hours left, for the sprint-end animation.
// Counting finished tickets would be a flat line with a cliff for teams that close everything on
// the last day, so it follows logged time instead.

const LEAVE = /time\s*off/i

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
  const work = tickets.filter((t) => !LEAVE.test(t.summary || ''))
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

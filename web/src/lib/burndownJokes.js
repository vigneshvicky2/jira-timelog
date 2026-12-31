// What Stint says about a finished burndown: a joke that fits its shape and a way to do better.
// Always about the sprint, never about a person. { icon, joke, tip }, most telling first.

const DAY = 864e5
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
/** The same sprint always gets the same line, a different sprint often another one. */
function pick(name, list) {
  let h = 0
  for (const c of name || '') h = (h * 31 + c.codePointAt(0)) >>> 0
  return list[h % list.length]
}

export function pointsJokes({ name, steps, start, end, total, left, pointed, all }) {
  const out = []
  const drops = steps.slice(1).map((s, i) => ({ at: s.at, by: steps[i].v - s.v })).filter((d) => d.by > 0)
  const burned = drops.reduce((a, d) => a + d.by, 0)
  const late = drops.filter((d) => d.at > end - DAY).reduce((a, d) => a + d.by, 0)
  const quiet = Math.floor(((drops[0]?.at ?? end) - start) / DAY)
  if (burned && late / burned >= 0.6 && quiet >= 3) {
    out.push({
      icon: '🪂',
      joke: pick(name, [
        `Flat for ${plural(quiet, 'day')}, then straight off a cliff. That's not a burndown, that's base jumping.`,
        `${plural(quiet, 'day')} of suspense, then everything closed at once. Netflix wants the rights.`,
        `Nothing for ${plural(quiet, 'day')}, then boom. The line had a deadline, not a plan.`,
      ]),
      tip: 'Move each ticket to Done the day it is finished, not on the last day.',
    })
  }
  if (all >= 4 && pointed / all < 0.5) {
    out.push({
      icon: '🕵️',
      joke: pick(name, [
        `${pointed} of ${all} tickets had points. The other ${all - pointed} were working undercover.`,
        `${plural(all - pointed, 'ticket')} had no points. Jira thinks you were on holiday.`,
      ]),
      tip: 'Give every ticket points in planning. Sprint poker does it in minutes.',
    })
  }
  const first = steps[0].v
  if (first < total * 0.5) {
    out.push({
      icon: '🎅',
      joke: pick(name, [
        `The sprint started with ${first} points. Even Santa writes the list before the trip.`,
        `${first} points on day one. Bold strategy: you can't be late for nothing.`,
      ]),
      tip: 'Add the points before you press Start sprint, so the ideal line has somewhere to start.',
    })
  } else if (total > first * 1.2) {
    out.push({
      icon: '🎈',
      joke: `The sprint grew from ${first} to ${total} points. Somebody kept feeding it.`,
      tip: 'When something new comes in, move something else out.',
    })
  }
  if (left > total * 0.02) {
    out.push({
      icon: '🧳',
      joke: `${plural(left, 'point')} packed a bag and moved to the next sprint.`,
      tip: 'Plan a little less, or split the big tickets so part of them can finish.',
    })
  }
  return out.length ? out : [{ icon: '🖼️', joke: 'A real, actual slope. Print it and hang it in the office.', tip: 'Whatever you did this sprint, do it again.' }]
}

export function hoursJokes({ name, points, total, left, logged }) {
  const out = []
  const burn = points.slice(1).map((p, i) => ({ date: p.date, by: points[i].left - p.left }))
  const even = total / burn.length
  const nap = burn.slice(0, -1).filter((b) => b.by < even * 0.3).length
  const last = burn[burn.length - 1].by
  if (left > total * 0.02) {
    out.push({
      icon: '🧳',
      joke: `${Math.round(left / 3600)}h didn't make it. They send their regards from the next sprint.`,
      tip: 'Check the hours left halfway through, while there is still time to move things.',
    })
  }
  if (last > total * 0.25) {
    out.push({
      icon: '🧹',
      joke: `The last day swept up ${Math.round((last / total) * 100)}% of the sprint. Somewhere a keyboard is still smoking.`,
      tip: 'Log time and close tickets as you go.',
    })
  }
  if (nap) {
    out.push({
      icon: '😴',
      joke: pick(name, [
        `The line took a nap for ${plural(nap, 'day')}. It looked peaceful, so nobody woke it.`,
        `${plural(nap, 'quiet day')}. Either deep focus or deep lunch.`,
      ]),
      tip: 'Log time daily, and plan fewer hours around holidays.',
    })
  }
  if (logged > total * 1.15) {
    out.push({
      icon: '🍕',
      joke: `Planned ${Math.round(total / 3600)}h, logged ${Math.round(logged / 3600)}h. The estimates were more of a mood.`,
      tip: "Use this sprint's real hours when you estimate the next one.",
    })
  }
  return out.length ? out : [{ icon: '🎯', joke: 'So close to the ideal line it looks photoshopped.', tip: 'Keep logging every day. It shows.' }]
}

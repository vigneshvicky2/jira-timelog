const DAY = 24 * 3600
const FIRST = 10 * 3600

const toSecs = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 3600 + m * 60
}
const toHhmm = (s) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`

/**
 * Start times for one day's ticket entries, so they follow each other from 10:00 instead of all
 * starting then. Each takes the first gap it fits in, around worklogs already in Jira and meeting
 * drafts. Entries that may already have been sent (see lib/sent.js) keep their time, because that
 * is how they are recognised. If the evening runs out, the morning before 10:00 is used; an entry
 * that fits nowhere stays at 10:00.
 * Returns Map(draft id -> 'HH:MM') for the entries that can move.
 */
export function stackStarts(drafts, worklogs = []) {
  const fixed = (d) => d.meetingKey || d.attempt
  const busy = [...worklogs, ...drafts.filter(fixed)].map((x) => [toSecs(x.start), toSecs(x.start) + x.seconds])
  const place = (secs, from) => {
    let t = from
    for (const [a, b] of busy.sort((x, y) => x[0] - y[0])) if (a < t + secs && b > t) t = Math.ceil(b / 60) * 60
    return t + secs <= DAY ? t : null
  }
  const out = new Map()
  for (const d of drafts) {
    if (fixed(d)) continue
    const t = place(d.seconds, FIRST) ?? place(d.seconds, 0) ?? FIRST
    busy.push([t, t + d.seconds])
    out.set(d.id, toHhmm(t))
  }
  return out
}

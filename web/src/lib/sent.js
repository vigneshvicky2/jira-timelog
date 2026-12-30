// Guards against logging the same entry twice when Jira saved it but the reply never arrived.
// Just before an entry is sent, the draft remembers what is being sent (its "attempt"). If the
// outcome stays unknown, the next try looks for that worklog in Jira before sending again.

const text = (t) => (t || '').replace(/\s+/g, ' ').trim()

/** Our clock and Jira's may differ a little. */
const CLOCK_SLACK = 10 * 60 * 1000

/** What is about to be sent. [known]: ids of worklogs already on that ticket and day, which can't be this one. */
export const attemptOf = (d, known = []) => ({
  at: Date.now(), key: d.issue.key, date: d.date, start: d.start, seconds: d.seconds, comment: text(d.comment), known,
})

/** True when a failed send may still have reached Jira (no reply, or a server error). */
export const outcomeUnknown = (e) => !e?.status || e.status === 408 || e.status >= 500

/** The worklog that [attempt] created, or null. [logs]: { id, date, start, seconds, comment, created }. */
export function findSent(attempt, logs) {
  return (
    logs.find(
      (w) =>
        !attempt.known.includes(w.id) &&
        w.date === attempt.date &&
        w.start === attempt.start &&
        w.seconds === attempt.seconds &&
        text(w.comment) === attempt.comment &&
        (!w.created || Date.parse(w.created) >= attempt.at - CLOCK_SLACK),
    ) || null
  )
}

/** False when the draft was edited after [attempt] was sent. */
export const sameEntry = (attempt, d) =>
  attempt.key === d.issue.key && attempt.date === d.date && attempt.start === d.start &&
  attempt.seconds === d.seconds && attempt.comment === text(d.comment)

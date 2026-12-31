import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildBurndown, finished, hoursView, pickSprint, pointsView } from '../src/lib/burndown.js'

const H = 3600
// Wed 16 Dec 2026 to Wed 23 Dec 2026, local time
const sprint = { name: 'S', start: '2026-12-16T09:00:00', end: '2026-12-23T18:00:00' }
const log = (date, h) => ({ date, seconds: h * H })
const t = (estimate, logs = [], extra) => ({ summary: 'Work', estimate: estimate * H, logs, ...extra })
const left = (b) => b.points.map((p) => p.left / H)

test('hours left fall as time is logged; weekend work counts on Monday', () => {
  const b = buildBurndown(sprint, [t(20, [log('2026-12-16', 4), log('2026-12-19', 2), log('2026-12-21', 4)])])
  assert.deepEqual(b.points.map((p) => p.date.slice(8)), ['16', '16', '17', '18', '21', '22', '23'])
  assert.deepEqual(left(b), [20, 16, 16, 16, 10, 10, 10])
  assert.equal(b.logged, 10 * H)
  assert.equal(finished(b), false)
})
test("going over one estimate doesn't hide work left on another ticket", () => {
  const b = buildBurndown(sprint, [t(4, [log('2026-12-16', 10)]), t(6)])
  assert.deepEqual(left(b).slice(0, 2), [10, 6])
  assert.equal(b.left, 6 * H)
})
test('a finished ticket has nothing left, one finished after the sprint does', () => {
  const b = buildBurndown(sprint, [t(5, [], { doneAt: '2026-12-23T12:30:00' }), t(3, [], { doneAt: '2026-12-28T10:00:00' })])
  assert.deepEqual(left(b), [8, 8, 8, 8, 8, 8, 3])
  assert.deepEqual([b.done, b.tickets], [1, 2])
})
test('time off is left out, and time from before the sprint is not planned again', () => {
  const b = buildBurndown(sprint, [t(10, [log('2026-12-14', 4)]), { ...t(72), summary: 'Time off' }])
  assert.equal(b.total, 6 * H)
  assert.equal(b.logged, 0)
  assert.equal(b.tickets, 1)
})
test('a sprint closed in the morning ends the day before, unless time was logged that day', () => {
  const s = { ...sprint, closed: '2026-12-23T10:00:00' }
  assert.equal(buildBurndown(s, [t(5)]).points.at(-1).date, '2026-12-22')
  assert.equal(buildBurndown(s, [t(5, [log('2026-12-23', 1)])]).points.at(-1).date, '2026-12-23')
  // tickets closed that same morning still count as done
  assert.equal(buildBurndown(s, [t(5, [], { doneAt: '2026-12-23T09:30:00' })]).left, 0)
})
test('nothing to draw without dates or estimates', () => {
  assert.equal(buildBurndown({ name: 'S' }, [t(5)]), null)
  assert.equal(buildBurndown(sprint, [t(0, [log('2026-12-16', 4)])]), null)
})
test("the last sprint is the team's own, not one a single ticket visited", () => {
  const ours = { id: 1, name: 'A', state: 'closed', completeDate: '2026-12-20T10:00:00Z' }
  const older = { id: 3, name: 'Z', state: 'closed', completeDate: '2026-12-01T10:00:00Z' }
  const theirs = { id: 2, name: 'B', state: 'closed', completeDate: '2026-12-25T10:00:00Z' }
  const issues = [{ key: 'RPC-1', sprints: [older, ours] }, { key: 'RPC-2', sprints: [older, ours, theirs] }]
  assert.equal(pickSprint(issues, 'RPC'), ours)
  assert.equal(pickSprint(issues, 'RPC', 'Z'), older)
  assert.equal(pickSprint([], 'RPC'), null)
})

// The real Santa Claus sprint's shape in Jira: 0 points at the start, 5 a few hours in, 4 and then 1 done on the last day.
const at = (s) => Date.parse(s)
const santa = { name: 'Santa Claus', start: '2026-12-15T09:00:00', end: '2026-12-29T09:00:00', closed: '2026-12-29T16:00:00' }
const pt = (points, set, done, extra = []) => ({
  points, done: !!done, created: at('2026-12-10T10:00:00'),
  history: [{ at: at(set), field: 'points', from: 0 }, ...(done ? [{ at: at(done), field: 'done', from: false }] : []), ...extra],
})
const two = [pt(4, '2026-12-15T13:00:00', '2026-12-29T10:00:00'), pt(1, '2026-12-15T13:00:00', '2026-12-29T13:00:00')]

test("story points follow Jira's chart: up when added, straight down when done", () => {
  const v = pointsView(santa, two, 27)
  assert.deepEqual(v.line.map((p) => p.v), [0, 0, 5, 5, 1, 1, 0, 0])
  assert.deepEqual([v.total, v.left, finished(v)], [5, 0, true])
  assert.equal(v.days.length, 15)
  assert.equal(v.days[5].v, 5)
  assert.equal(v.weekends.length, 2)
  assert.equal(v.stats(1)[1][1], 5)
  assert.deepEqual(v.jokes.map((j) => j.icon), ['🪂', '🕵️', '🎅'])
})
test('points count only while the ticket is in the sprint', () => {
  const added = pt(3, '2026-12-11T10:00:00', null, [{ at: at('2026-12-18T10:00:00'), field: 'inSprint', from: false }])
  const v = pointsView(santa, [pt(5, '2026-12-11T10:00:00', '2026-12-17T10:00:00'), added], 2)
  assert.deepEqual(v.line.map((p) => p.v), [5, 5, 0, 0, 3, 3])
  assert.equal(finished(v), false)
  // finished after the sprint closed: still left over
  assert.equal(pointsView(santa, [pt(5, '2026-12-11T10:00:00', '2026-12-30T10:00:00')], 1).left, 5)
})
test('a steady sprint gets praise, and no points means no points chart', () => {
  const steady = ['16', '18', '21', '23', '28'].map((d) => pt(2, '2026-12-11T10:00:00', `2026-12-${d}T12:00:00`))
  assert.deepEqual(pointsView(santa, steady, 5).jokes.map((j) => j.icon), ['🖼️'])
  assert.equal(pointsView(santa, [], 5), null)
})
test('the hours view draws the same numbers in hours', () => {
  const v = hoursView(buildBurndown(sprint, [t(20, [log('2026-12-16', 4)])]))
  assert.deepEqual([v.total, v.left, v.line[1].v], [20, 16, 16])
  assert.ok(v.jokes.length)
})

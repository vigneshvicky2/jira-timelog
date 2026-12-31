import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildBurndown, finished, pickSprint } from '../src/lib/burndown.js'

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

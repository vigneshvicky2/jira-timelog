import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stackStarts } from '../src/lib/stack.js'

const H = 3600
const d = (id, hours, extra) => ({ id, seconds: hours * H, start: '10:00', ...extra })
const starts = (drafts, logs) => Object.fromEntries(stackStarts(drafts, logs))

test('tickets follow each other from 10:00', () => {
  assert.deepEqual(starts([d(1, 2), d(2, 1.5), d(3, 1)]), { 1: '10:00', 2: '12:00', 3: '13:30' })
})
test('they go around meetings and logged time, using gaps that fit', () => {
  const meeting = d(9, 1, { start: '11:00', meetingKey: 'm' })
  assert.deepEqual(starts([d(1, 2), meeting, d(2, 1)], [d('w', 0.5, { start: '14:00' })]), { 1: '12:00', 2: '10:00' })
})
test('an entry that may already be in Jira keeps its time', () => {
  assert.deepEqual(starts([d(1, 1, { attempt: {} }), d(2, 1)]), { 2: '11:00' })
})
test('a long day spills into the morning, never past midnight', () => {
  assert.deepEqual(starts([d(1, 13), d(2, 2), d(3, 9)]), { 1: '10:00', 2: '00:00', 3: '10:00' })
})

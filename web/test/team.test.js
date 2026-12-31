import assert from 'node:assert/strict'
import { test } from 'node:test'
import { markOtherTeams, resolveTeam, teamSprint } from '../src/lib/team.js'

const MISSION = { id: 1, name: 'Mission 2027', end: '2027-01-13T10:00:00Z' }
const ZIR = { id: 2, name: 'ZIR Q4 2026 Sprint 7', end: '2027-01-01T10:00:00Z' }
const t = (key, sprintInfo) => ({ key, sprintInfo })
const rpc = [1, 2, 3, 4, 5, 6].map((n) => t(`RPC-${n}`, MISSION))
const zir = t('ZIR-5573', ZIR)
const RPC = { key: 'RPC', picked: true }
const AUTO = { key: 'RPC', picked: false }
const others = (issues, project, sprint) => markOtherTeams(issues, project, sprint).filter((i) => i.otherTeam).map((i) => i.key)

test("another team's ticket doesn't replace the user's sprint, even when it ends sooner", () => {
  const issues = [zir, ...rpc]
  assert.equal(teamSprint(issues, 'RPC'), MISSION)
  assert.deepEqual(others(issues, 'RPC', MISSION), ['ZIR-5573'])
})
test('tickets from several projects: the user is asked, however many each has', () => {
  assert.deepEqual(resolveTeam([zir, ...rpc], null), { team: null, ask: ['RPC', 'ZIR'] })
  assert.deepEqual(resolveTeam([zir], AUTO), { team: AUTO, ask: ['RPC', 'ZIR'] })
  // nothing is called another team's until they answer
  assert.deepEqual(others([zir, ...rpc], undefined, null), [])
})
test('the picked team stays, even when most tickets are from another team', () => {
  const issues = [...Array.from({ length: 10 }, (_, n) => t(`ZIR-${n}`, ZIR)), rpc[0]]
  assert.deepEqual(resolveTeam(issues, RPC), { team: RPC, ask: [] })
  assert.equal(teamSprint(issues, 'RPC'), MISSION)
  assert.equal(others(issues, 'RPC', MISSION).length, 10)
})
test("between sprints the team is kept and the other team's sprint isn't used", () => {
  assert.deepEqual(resolveTeam([zir], RPC), { team: RPC, ask: [] })
  assert.equal(teamSprint([zir], 'RPC'), null)
  assert.deepEqual(others([zir], 'RPC', null), ['ZIR-5573'])
  assert.deepEqual(resolveTeam([], AUTO), { team: AUTO, ask: [] })
})
test('one project only: used without asking', () => {
  assert.deepEqual(resolveTeam(rpc, null), { team: AUTO, ask: [] })
  assert.deepEqual(resolveTeam([], null), { team: null, ask: [] })
})
test('one team only: nothing is marked as another team', () => {
  assert.deepEqual(others(rpc, 'RPC', teamSprint(rpc, 'RPC')), [])
  // sprint details unavailable
  assert.deepEqual(others([t('RPC-1'), t('WEB-1')], 'RPC', null), [])
})
test("tickets from other projects in the team's own sprint stay with the team", () => {
  const issues = [...rpc, t('WEB-1', MISSION)]
  assert.deepEqual(others(issues, 'RPC', teamSprint(issues, 'RPC')), [])
})
test("a team ticket pulled into another team's sprint doesn't switch the sprint", () => {
  assert.equal(teamSprint([t('RPC-9', ZIR), ...rpc], 'RPC'), MISSION)
})

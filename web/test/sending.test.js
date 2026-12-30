// Runs the real store and Jira client against a small fake Jira.
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { parseStarted } from '../src/lib/time.js'

const disk = new Map([
  ['tl.config', JSON.stringify({ site: 'x.atlassian.net', email: 'a@b.c', token: 't' })],
  ['tl.me', JSON.stringify({ accountId: 'me', displayName: 'Me' })],
])
globalThis.localStorage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v), removeItem: (k) => disk.delete(k) }
globalThis.location = new URL('http://localhost/')
globalThis.__APP_VERSION__ = '0.0.0'
const listeners = {}
globalThis.window = { addEventListener: (n, f) => (listeners[n] = f) }

const jira = { logs: [], status: 'indeterminate', onPost: null, deletes: [], offline: false }
let nextId = 1 // like Jira, never reuse an id
const reply = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status })
globalThis.fetch = async (path, { method, body, keepalive }) => {
  if (jira.offline) throw new TypeError('Failed to fetch')
  const url = new URL(path, 'http://localhost')
  if (method === 'POST' && url.pathname.endsWith('/search/jql')) return reply(200, { issues: [], isLast: true })
  if (method === 'POST' && url.pathname.endsWith('/worklog')) {
    const b = JSON.parse(body)
    const save = () => {
      const w = { id: String(nextId++), author: { accountId: 'me' }, created: new Date().toISOString(), ...b }
      jira.logs.push(w)
      return w
    }
    return jira.onPost ? jira.onPost(save) : reply(201, save())
  }
  if (method === 'DELETE') {
    jira.deletes.push({ id: url.pathname.split('/').pop(), keepalive })
    return reply(204)
  }
  if (url.pathname.endsWith('/worklog')) {
    const t = (w) => { const p = parseStarted(w.started); return new Date(`${p.date}T${p.time}`).getTime() }
    return reply(200, { worklogs: jira.logs.filter((w) => t(w) >= +url.searchParams.get('startedAfter') && t(w) <= +url.searchParams.get('startedBefore')) })
  }
  if (url.pathname.endsWith('/field')) return reply(200, [])
  return reply(200, { fields: { status: { name: 'S', statusCategory: { key: jira.status } } } })
}

const { useStore } = await import('../src/store.js')
const S = () => useStore.getState()
await S().init()

const issue = { key: 'AB-1', summary: 'Work' }
const day = S().today
const savedThenLost = (save) => { save(); throw new TypeError('Failed to fetch') }
const add = (seconds = 3600, comment = 'did  things\nand more') => S().setCell(day, issue, seconds, comment)

beforeEach(() => {
  Object.assign(jira, { logs: [], status: 'indeterminate', onPost: null, deletes: [], offline: false })
  useStore.setState({ drafts: [], worklogs: {}, retrying: {} })
})

test('a saved entry whose reply was lost is not logged twice', async () => {
  add()
  jira.onPost = savedThenLost
  await S().submitAll()
  assert.equal(S().drafts.length, 1)
  assert.ok(JSON.parse(disk.get('tl.drafts'))[0].attempt, 'the attempt survives a reload')
  jira.onPost = null
  await S().submitOne(S().drafts[0].id)
  assert.equal(jira.logs.length, 1)
  assert.equal(S().drafts.length, 0)
})

test('a server error after saving is treated the same way', async () => {
  add()
  jira.onPost = (save) => { save(); return reply(504, {}) }
  await S().submitAll()
  jira.onPost = null
  await S().submitAll()
  assert.equal(jira.logs.length, 1)
})

test('an entry that never reached Jira is sent on retry', async () => {
  add()
  jira.onPost = () => { throw new TypeError('Failed to fetch') }
  await S().submitAll()
  jira.onPost = null
  await S().submitAll()
  assert.equal(jira.logs.length, 1)
  assert.equal(S().drafts.length, 0)
})

test('while Jira is unreachable a retry sends nothing and stays careful', async () => {
  add()
  jira.onPost = savedThenLost
  await S().submitAll()
  jira.offline = true
  await S().submitAll()
  assert.ok(S().drafts[0].attempt)
  jira.offline = false
  jira.onPost = null
  await S().submitAll()
  assert.equal(jira.logs.length, 1)
})

test('two genuinely identical entries can both be logged', async () => {
  add()
  await S().submitAll()
  add()
  jira.onPost = () => { throw new TypeError('Failed to fetch') }
  await S().submitAll()
  jira.onPost = null
  await S().submitAll()
  assert.equal(jira.logs.length, 2)
})

test('an entry edited after a lost reply explains itself before logging more', async () => {
  add()
  jira.onPost = savedThenLost
  await S().submitAll()
  jira.onPost = null
  add(7200)
  await S().submitAll()
  assert.equal(jira.logs.length, 1)
  assert.match(S().drafts[0].error, /already saved 1h on AB-1/)
  await S().submitAll()
  assert.equal(jira.logs.length, 2)
})

test('a refusal from Jira leaves no attempt behind', async () => {
  add()
  jira.onPost = () => reply(400, { errorMessages: ['No'] })
  await S().submitAll()
  assert.equal(S().drafts[0].attempt, null)
})

test('Log all skips an entry that is already being retried', async () => {
  add()
  await Promise.all([S().submitOne(S().drafts[0].id), S().submitAll()])
  assert.equal(jira.logs.length, 1)
})

test('To Do tickets are refused', async () => {
  add()
  jira.status = 'new'
  await S().submitAll()
  assert.equal(jira.logs.length, 0)
  assert.match(S().drafts[0].error, /Move it to In Progress/)
})

test('two tickets on one day do not overlap in Jira', async () => {
  add()
  S().setCell(day, { key: 'AB-2', summary: 'Other' }, 1800)
  await S().submitAll()
  assert.deepEqual(jira.logs.map((w) => parseStarted(w.started).time), ['10:00', '11:00'])
})

const log = { id: '77', key: 'AB-1', date: day, start: '10:00', seconds: 3600 }

test('closing the tab sends the delete with keepalive, and the next visit checks it', async () => {
  S().deleteWorklog(log)
  listeners.pagehide()
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(jira.deletes, [{ id: '77', keepalive: true }])
  assert.equal(JSON.parse(disk.get('tl.closingDeletes')).length, 1)
  await S().finishDeletes()
  assert.equal(jira.deletes.length, 2)
  assert.equal(disk.has('tl.closingDeletes'), false)
})

test('a closing delete that failed offline is kept for a later visit', async () => {
  S().deleteWorklog(log)
  jira.offline = true
  listeners.pagehide()
  await S().finishDeletes()
  assert.equal(JSON.parse(disk.get('tl.closingDeletes')).length, 1)
  jira.offline = false
  await S().finishDeletes()
  assert.equal(disk.has('tl.closingDeletes'), false)
})

// Vercel Function: sprint poker rooms.
//   GET  /api/poker?room=<code>&id=<player>   (x-poker-key: <secret>)  → the room as that player sees it
//   POST /api/poker  { action, room, id, ...payload }                  → create, join, vote, reveal, ...
// Anyone with a room's link can join by name, so teammates don't need a Stint account. Codes are
// random and unguessable. Jira credentials never come here.
import { createHash } from 'node:crypto'
import { PokerError, createRooms, memoryStore } from './_lib/poker.js'
import { redisEnabled, redisStore } from './_lib/redis.js'

const MAX_BODY = 32_000
const ROOMS_PER_HOUR = 30

// Vercel runs many instances that don't share memory, so memory is only for local runs.
const store = redisEnabled() ? redisStore : process.env.VERCEL ? null : memoryStore()
const rooms = store && createRooms(store)

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

async function answer(work) {
  if (!rooms) return json({ error: 'not_configured', message: 'Sprint poker needs a Redis store on this server. See the README.' }, 501)
  try {
    return json(await work())
  } catch (e) {
    if (e instanceof PokerError) return json({ error: e.code, message: e.message }, e.status)
    console.error('poker', e)
    return json({ error: 'server', message: 'The room could not be reached. Trying again.' }, 502)
  }
}

export function GET(request) {
  const q = new URL(request.url).searchParams
  return answer(() => rooms.look(q.get('room'), q.get('id'), request.headers.get('x-poker-key')))
}

export async function POST(request) {
  // a custom header can't be sent cross-site without CORS, which this endpoint never grants
  if (request.headers.get('x-stint') !== '1') return json({ error: 'forbidden' }, 403)
  const raw = await request.text()
  if (raw.length > MAX_BODY) return json({ error: 'invalid', message: 'That is too much at once.' }, 413)
  let body
  try {
    body = JSON.parse(raw)
  } catch {
    body = null
  }
  if (!body || typeof body !== 'object') return json({ error: 'invalid', message: 'Bad request.' }, 400)
  const { action, room, id, ...payload } = body
  return answer(async () => {
    if (action === 'create') {
      const ip = (request.headers.get('x-forwarded-for') || 'local').split(',')[0].trim()
      const who = createHash('sha256').update(ip + (process.env.SESSION_SECRET || '')).digest('hex').slice(0, 20)
      if ((await store.count(who)) > ROOMS_PER_HOUR) throw new PokerError(429, 'busy', 'Too many rooms from this network. Try again in an hour.')
      return rooms.create(payload)
    }
    if (action === 'join') return rooms.join(room, payload)
    return { view: await rooms.act(room, id, request.headers.get('x-poker-key'), action, payload) }
  })
}

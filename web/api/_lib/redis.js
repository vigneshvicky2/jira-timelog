// Sprint poker rooms in Upstash Redis over its REST API (Vercel → Storage → Upstash for Redis sets
// the variables). Rooms delete themselves a day after they were last used.

// Vercel lets you put a prefix on the names when connecting the store (e.g. STINY_KV_REST_API_URL)
const named = (name) => process.env[name] || process.env[Object.keys(process.env).find((k) => k.endsWith('_' + name))]
const URL_ = () => named('KV_REST_API_URL') || process.env.UPSTASH_REDIS_REST_URL
const TOKEN = () => named('KV_REST_API_TOKEN') || process.env.UPSTASH_REDIS_REST_TOKEN
const TTL = 60 * 60 * 24

export const redisEnabled = () => !!(URL_() && TOKEN())

async function run(...commands) {
  const res = await fetch(`${URL_().replace(/\/$/, '')}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN()}`, 'content-type': 'application/json' },
    body: JSON.stringify(commands),
  })
  const out = await res.json().catch(() => null)
  const failed = Array.isArray(out) ? out.find((r) => r.error) : out
  if (!res.ok || !Array.isArray(out) || failed) throw new Error(`Redis: ${failed?.error || res.status}`)
  return out.map((r) => r.result)
}

const room = (code) => `stint:poker:${code}`

export const redisStore = {
  async read(code) {
    const [flat] = await run(['HGETALL', room(code)])
    if (!flat?.length) return null
    const out = {}
    for (let i = 0; i < flat.length; i += 2) out[flat[i]] = JSON.parse(flat[i + 1])
    return out
  },
  async write(code, fields) {
    await run(['HSET', room(code), ...Object.entries(fields).flatMap(([k, v]) => [k, JSON.stringify(v)])], ['EXPIRE', room(code), TTL])
  },
  async remove(code, fields) {
    await run(['HDEL', room(code), ...fields])
  },
  /** How many times [id] came by in the current hour. */
  async count(id) {
    const key = `stint:rate:${id}:${Math.floor(Date.now() / 3_600_000)}`
    const [n] = await run(['INCR', key], ['EXPIRE', key, 3600])
    return n
  },
}

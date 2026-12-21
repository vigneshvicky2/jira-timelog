// Atlassian OAuth 2.0 (3LO) helpers shared by the /api/auth/* functions and the Jira relay.
// People sign in on Atlassian's own consent screen, so nobody pastes an API token into Stint.
// The client secret stays on the server. The session (access + refresh token) lives only in an
// AES-256-GCM encrypted, HttpOnly cookie: nothing is stored server-side.
//
// Env: ATLASSIAN_CLIENT_ID, ATLASSIAN_CLIENT_SECRET, SESSION_SECRET (any long random string).
// Optional: OAUTH_REDIRECT_URI (defaults to <origin>/api/auth/callback).
// Files under api/_lib are not deployed as functions (leading underscore).

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

export const SCOPES = 'read:jira-work write:jira-work read:jira-user offline_access'
const AUTH_URL = 'https://auth.atlassian.com/authorize'
const TOKEN_URL = 'https://auth.atlassian.com/oauth/token'
const RESOURCES_URL = 'https://api.atlassian.com/oauth/token/accessible-resources'
const SESSION = 'stint_s'
const STATE = 'stint_state'
const CHUNK = 3500
const MAX_CHUNKS = 4
const SESSION_AGE = 60 * 60 * 24 * 90 // refresh tokens expire after 90 days of inactivity

export const enabled = () =>
  !!(process.env.ATLASSIAN_CLIENT_ID && process.env.ATLASSIAN_CLIENT_SECRET && process.env.SESSION_SECRET)

export const json = (obj, status = 200, cookies = []) => {
  const headers = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' })
  for (const c of cookies) headers.append('set-cookie', c)
  return new Response(JSON.stringify(obj), { status, headers })
}

export const redirect = (location, cookies = []) => {
  const headers = new Headers({ location, 'cache-control': 'no-store' })
  for (const c of cookies) headers.append('set-cookie', c)
  return new Response(null, { status: 302, headers })
}

export const redirectUri = (request) =>
  process.env.OAUTH_REDIRECT_URI || `${new URL(request.url).origin}/api/auth/callback`

// ---------- cookies ----------

function readCookies(request) {
  const out = {}
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim()
  }
  return out
}

function cookie(request, name, value, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}

// ---------- encryption ----------

const key = () => createHash('sha256').update(process.env.SESSION_SECRET || '').digest()

function seal(obj) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')
}

function open(text) {
  try {
    const buf = Buffer.from(text, 'base64url')
    const d = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12))
    d.setAuthTag(buf.subarray(12, 28))
    return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'))
  } catch {
    return null
  }
}

// ---------- session ----------

/** { at, rt, exp, cloudId, site } or null. The session is split over a few cookies (4 KB limit). */
export function readSession(request) {
  const all = readCookies(request)
  let text = ''
  for (let i = 0; i < MAX_CHUNKS && all[`${SESSION}${i}`]; i++) text += all[`${SESSION}${i}`]
  return text ? open(text) : null
}

export function sessionCookies(request, session) {
  const text = seal(session)
  const out = []
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const part = text.slice(i * CHUNK, (i + 1) * CHUNK)
    out.push(part ? cookie(request, `${SESSION}${i}`, part, SESSION_AGE) : cookie(request, `${SESSION}${i}`, '', 0))
  }
  if (text.length > CHUNK * MAX_CHUNKS) throw new Error('Session too large for cookies')
  return out
}

export const clearSession = (request) =>
  Array.from({ length: MAX_CHUNKS }, (_, i) => cookie(request, `${SESSION}${i}`, '', 0))

// ---------- login state (CSRF protection for the callback) ----------

/**
 * A random state, kept with the Jira site the person asked for (if any) and, for the Android app,
 * its PKCE challenge. Sealed into a short-lived cookie so it can't be read or altered.
 */
export function newState(request, { site = '', app = null, challenge = null } = {}) {
  const state = randomBytes(24).toString('base64url')
  return { state, cookie: cookie(request, STATE, seal({ state, site, app, challenge }), 600) }
}

export function readState(request) {
  const raw = readCookies(request)[STATE]
  return raw ? open(raw) : null
}

// ---------- Android app hand-off ----------
// The browser can't give the app a cookie, so the callback sends a short-lived sealed code to
// stint://auth. The code only works with the PKCE verifier that never left the phone, so an app
// that intercepts the link gets nothing usable. The app then holds the access token (short-lived)
// and an opaque "handle": the refresh token sealed with SESSION_SECRET, usable only via this server.

const APP_CODE_TTL = 120_000

export const sealAppCode = (session, challenge) => seal({ kind: 'app-code', session, challenge, exp: Date.now() + APP_CODE_TTL })

export function openAppCode(code, verifier) {
  const c = open(code)
  if (!c || c.kind !== 'app-code' || c.exp < Date.now() || !verifier) return null
  const hash = createHash('sha256').update(verifier).digest('base64url')
  return hash === c.challenge ? c.session : null
}

export const sealHandle = (s) => seal({ kind: 'app-handle', rt: s.rt, cloudId: s.cloudId, site: s.site })

export function openHandle(handle) {
  const h = open(handle || '')
  return h && h.kind === 'app-handle' ? h : null
}

/** What the app keeps: never the refresh token itself. */
export const appSession = (s) => ({ accessToken: s.at, expiresAt: s.exp, cloudId: s.cloudId, site: s.site, handle: sealHandle(s) })
export const clearState = (request) => cookie(request, STATE, '', 0)

// ---------- Atlassian calls ----------

export function authorizeUrl(request, state) {
  const q = new URLSearchParams({
    audience: 'api.atlassian.com',
    client_id: process.env.ATLASSIAN_CLIENT_ID,
    scope: SCOPES,
    redirect_uri: redirectUri(request),
    state,
    response_type: 'code',
    prompt: 'consent',
  })
  return `${AUTH_URL}?${q}`
}

async function tokenCall(body) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_id: process.env.ATLASSIAN_CLIENT_ID,
      client_secret: process.env.ATLASSIAN_CLIENT_SECRET,
      ...body,
    }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.access_token) {
    const err = new Error(data.error_description || data.error || `Atlassian token call failed (${res.status})`)
    err.status = res.status
    throw err
  }
  return data
}

const fromTokens = (t, prev = {}) => ({
  ...prev,
  at: t.access_token,
  rt: t.refresh_token || prev.rt, // Atlassian rotates refresh tokens
  exp: Date.now() + (t.expires_in || 3600) * 1000,
})

export async function exchangeCode(request, code) {
  return fromTokens(await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(request) }))
}

export async function refreshSession(session) {
  if (!session?.rt) throw Object.assign(new Error('Not signed in'), { status: 401 })
  return fromTokens(await tokenCall({ grant_type: 'refresh_token', refresh_token: session.rt }), session)
}

/** Jira sites this login can reach: [{ cloudId, site, name }]. */
export async function jiraSites(accessToken) {
  const res = await fetch(RESOURCES_URL, { headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' } })
  if (!res.ok) throw new Error(`Couldn't list your Jira sites (${res.status})`)
  const list = await res.json()
  return list
    .filter((r) => (r.scopes || []).some((s) => s.includes('jira')))
    .map((r) => ({ cloudId: r.id, site: new URL(r.url).host.toLowerCase(), name: r.name }))
}

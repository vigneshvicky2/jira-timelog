// Vercel Function: relays Jira Cloud REST v3 calls for the Timelog web app.
// Browsers can't call Jira directly (no CORS), so the page calls this same-origin endpoint.
// Only Jira REST v3 is reachable. Nothing is stored or logged.
// Two ways in:
//  - Atlassian sign-in (OAuth 3LO): header x-stint-auth: oauth. The token comes from the encrypted
//    session cookie and the call goes to https://api.atlassian.com/ex/jira/<cloudId>/rest/api/3/*.
//    An expired access token answers 401 { error: 'expired' } so the page refreshes it once and retries.
//  - Legacy API token: Basic auth header + x-jira-site, relayed to https://<name>.atlassian.net/rest/api/3/*.
// vercel.json rewrites /api/jira/<path>?<query> to /api/jira?path=<path>&<query>.

import { readSession } from './_lib/oauth.js'

const SITE_RE = /^[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$/i

const json = (obj, status) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

async function relay(request) {
  const url = new URL(request.url)
  const path = (url.searchParams.get('path') || '').replace(/^\/+/, '')
  if (!path.startsWith('rest/api/3/') || path.includes('..')) return json({ errorMessages: ['Only Jira REST v3 is allowed'] }, 403)
  // PUT only edits a ticket's own fields (saving a story point estimate from sprint poker)
  if (request.method === 'PUT' && !/^rest\/api\/3\/issue\/[A-Za-z0-9_-]+$/.test(path)) return json({ errorMessages: ['Not allowed'] }, 403)
  url.searchParams.delete('path')
  const query = url.searchParams.toString()

  let base, auth
  if (request.headers.get('x-stint-auth') === 'oauth') {
    const s = readSession(request)
    if (!s) return json({ error: 'signed_out', errorMessages: ['Sign in with Atlassian again.'] }, 401)
    if (s.exp < Date.now() + 30_000) return json({ error: 'expired', errorMessages: ['Session expired'] }, 401)
    base = `https://api.atlassian.com/ex/jira/${s.cloudId}`
    auth = `Bearer ${s.at}`
  } else {
    const site = (request.headers.get('x-jira-site') || '').trim().toLowerCase()
    if (!SITE_RE.test(site)) return json({ errorMessages: ['Invalid Jira site. Use your-team.atlassian.net'] }, 400)
    auth = request.headers.get('authorization')
    if (!auth || !auth.startsWith('Basic ')) return json({ errorMessages: ['Missing credentials'] }, 401)
    base = `https://${site}`
  }

  const upstream = await fetch(`${base}/${path}${query ? '?' + query : ''}`, {
    method: request.method,
    headers: {
      authorization: auth,
      accept: 'application/json',
      'content-type': 'application/json',
      'x-atlassian-token': 'no-check',
    },
    body: request.method === 'POST' || request.method === 'PUT' ? await request.text() : undefined,
    redirect: 'manual',
  })
  // 204/205/304 must have no body: passing one (even empty) makes Response() throw, which turned
  // every successful transition or worklog delete into a 500 after Jira had already done it.
  const empty = upstream.status === 204 || upstream.status === 205 || upstream.status === 304
  return new Response(empty ? null : await upstream.arrayBuffer(), {
    status: upstream.status,
    headers: { 'content-type': upstream.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' },
  })
}

export const GET = relay
export const POST = relay
export const PUT = relay
export const DELETE = relay
